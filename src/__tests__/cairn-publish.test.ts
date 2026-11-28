import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createHmac } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ReleaseKitConfig } from '../config';
import { npmPackage } from '../manifest';
import { patchNotesDirTarget } from '../notes-target';
import { cutRelease } from '../publish';
import { stableSemver } from '../version';
import {
  buildDeployedReleaseArtifact,
  deriveCairnReleaseNotesSecret,
  publishReleaseNotesToCairn,
} from '../cairn-publish';
import type { CairnFetch } from '../cairn-publish';

const PAGE_URL = 'https://cairn.example/notes/demo/1.0.1';

let rootDir: string;
let config: ReleaseKitConfig;

function makeConfig(dir: string): ReleaseKitConfig {
  return {
    productName: 'Demo App',
    stage: 'stable',
    rootDir: dir,
    paths: { notesDir: 'docs/patch-notes', indexPath: 'docs/PATCH_NOTES.md' },
    kinds: [{ id: 'fixed', heading: 'Fixed' }],
    versionStrategy: stableSemver(),
    manifest: npmPackage(),
    hygiene: {
      baseRef: 'HEAD',
      relevantPrefixes: [],
      relevantFiles: [],
      relevantScriptPrefixes: [],
      relevantDocFiles: [],
      noteCommandHelp: 'npm run release:note',
      publishCommandHelp: 'npm run release:cut',
    },
    titleTemplate: '# {productName} {version}',
    versionLabel: 'Version',
    currentVersionLabel: 'Current version',
    fragmentBodyPlaceholder: 'Describe the change in one short paragraph before publishing.',
    releaseNoteIntroTemplate: 'Notes gathered from `{notesDir}/unreleased/`.',
    indexIntroTemplate: 'Notes gathered from `{notesDir}/unreleased/*.md`.',
    notesTarget: patchNotesDirTarget(),
  };
}

function jsonResponse(status: number, body: unknown): Awaited<ReturnType<CairnFetch>> {
  return { status, json: async () => body };
}

beforeEach(() => {
  rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'release-kit-cairn-'));
  fs.writeFileSync(path.join(rootDir, 'package.json'), `${JSON.stringify({ name: 'demo-app', version: '1.0.0' }, null, 2)}\n`, 'utf8');
  const unreleased = path.join(rootDir, 'docs', 'patch-notes', 'unreleased');
  fs.mkdirSync(unreleased, { recursive: true });
  fs.writeFileSync(path.join(unreleased, 'fixed-thing.md'), ['---', 'kind: fixed', 'summary: Fixed a thing', '---', '', 'A real impact paragraph.', ''].join('\n'), 'utf8');
  config = makeConfig(rootDir);
  cutRelease(config, { date: '2026-08-01', commit: 'abc1234' });
});

afterEach(() => {
  fs.rmSync(rootDir, { recursive: true, force: true });
});

describe('buildDeployedReleaseArtifact', () => {
  test('builds the artifact for the current version from the release file and archive', () => {
    const artifact = buildDeployedReleaseArtifact(config, 'deadbeef');
    expect(artifact.version).toBe('1.0.1');
    expect(artifact.commit).toBe('deadbeef');
    expect(artifact.date).toBe('2026-08-01');
    expect(artifact.fragmentCount).toBe(1);
    expect(artifact.product).toBe('demo-app');
    expect(artifact.artifactRef).toBe(path.join('docs', 'patch-notes', 'releases', '1.0.1.md'));
    expect(artifact.renderedNotes).toContain('Fixed a thing');
  });

  test('throws when the release file for the current version is missing', () => {
    fs.rmSync(path.join(rootDir, 'docs', 'patch-notes', 'releases', '1.0.1.md'));
    expect(() => buildDeployedReleaseArtifact(config, 'deadbeef')).toThrow();
  });
});

describe('deriveCairnReleaseNotesSecret', () => {
  test('matches a known HMAC-SHA256 vector over "release-notes:<projectId>"', () => {
    expect(deriveCairnReleaseNotesSecret('key', 'release-notes-vector')).toBe(
      '603570959fd99b886e50756fe3b5663f38040cffb1f8e0563b6b939ac0b63dd1',
    );
  });
});

describe('publishReleaseNotesToCairn', () => {
  const base = () => ({ config, revision: 'deadbeef', projectId: 'proj_demo', secret: 's3cret' });

  test('signs the exact body with an independently computed HMAC and posts it', async () => {
    const fetchImpl = vi.fn<CairnFetch>(async () => jsonResponse(201, { data: { status: 'imported', version: '1.0.1', url: PAGE_URL } }));
    const result = await publishReleaseNotesToCairn({ ...base(), fetchImpl, endpoint: 'https://cairn.test/hook' });
    expect(result).toEqual({ status: 'imported', url: PAGE_URL });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('https://cairn.test/hook');
    expect(init.method).toBe('POST');
    expect(init.headers['content-type']).toBe('application/json');
    expect(init.headers['x-hub-signature-256']).toBe(`sha256=${createHmac('sha256', 's3cret').update(init.body).digest('hex')}`);
    const parsed = JSON.parse(init.body);
    expect(Object.keys(parsed)).toEqual(['projectId', 'revision', 'releaseNotes']);
    expect(parsed.projectId).toBe('proj_demo');
    expect(parsed.revision).toBe('deadbeef');
    expect(parsed.releaseNotes.version).toBe('1.0.1');
  });

  test('defaults to the production endpoint', async () => {
    const fetchImpl = vi.fn<CairnFetch>(async () => jsonResponse(200, { data: { status: 'unchanged', version: '1.0.1', url: PAGE_URL } }));
    await publishReleaseNotesToCairn({ ...base(), fetchImpl });
    expect(fetchImpl.mock.calls[0][0]).toBe('https://cairn.andrewvpopov.com/api/webhooks/release-notes');
  });

  test.each([201, 200])('%i with a null or absent url still succeeds with url null', async (status) => {
    for (const data of [{ status: 'imported', version: '1.0.1', url: null }, { status: 'imported', version: '1.0.1' }]) {
      const fetchImpl: CairnFetch = async () => jsonResponse(status, { data });
      const result = await publishReleaseNotesToCairn({ ...base(), fetchImpl });
      expect(result).toEqual({ status: status === 201 ? 'imported' : 'unchanged', url: null });
    }
  });

  test('200 returns unchanged with the url', async () => {
    const fetchImpl: CairnFetch = async () => jsonResponse(200, { data: { status: 'unchanged', version: '1.0.1', url: PAGE_URL } });
    expect(await publishReleaseNotesToCairn({ ...base(), fetchImpl })).toEqual({ status: 'unchanged', url: PAGE_URL });
  });

  test('422 returns rejected with the reason from data.reason', async () => {
    const log = vi.fn();
    const fetchImpl: CairnFetch = async () => jsonResponse(422, { data: { status: 'rejected', reason: 'digest mismatch' } });
    expect(await publishReleaseNotesToCairn({ ...base(), fetchImpl, log })).toEqual({ status: 'rejected', url: null, reason: 'digest mismatch' });
    expect(log).toHaveBeenCalledWith(expect.stringContaining('digest mismatch'));
  });

  test('422 falls back to error.message for the reason', async () => {
    const fetchImpl: CairnFetch = async () => jsonResponse(422, { error: { message: 'bad notes' } });
    expect(await publishReleaseNotesToCairn({ ...base(), fetchImpl, log: () => {} })).toEqual({ status: 'rejected', url: null, reason: 'bad notes' });
  });

  test.each([401, 500])('%i returns failed', async (status) => {
    const log = vi.fn();
    const fetchImpl: CairnFetch = async () => jsonResponse(status, { error: { message: 'nope' } });
    const result = await publishReleaseNotesToCairn({ ...base(), fetchImpl, log });
    expect(result.status).toBe('failed');
    expect(result.url).toBeNull();
    expect(result.reason).toContain(String(status));
    expect(log).toHaveBeenCalledTimes(1);
  });

  test('a non-JSON error body still returns failed', async () => {
    const fetchImpl: CairnFetch = async () => ({ status: 502, json: async () => { throw new SyntaxError('bad json'); } });
    expect(await publishReleaseNotesToCairn({ ...base(), fetchImpl, log: () => {} })).toMatchObject({ status: 'failed', url: null });
  });

  test('a fetch that throws returns failed and logs', async () => {
    const log = vi.fn();
    const fetchImpl: CairnFetch = async () => { throw new Error('connect ECONNREFUSED'); };
    const result = await publishReleaseNotesToCairn({ ...base(), fetchImpl, log });
    expect(result).toEqual({ status: 'failed', url: null, reason: 'connect ECONNREFUSED' });
    expect(log).toHaveBeenCalledWith(expect.stringContaining('ECONNREFUSED'));
  });

  test('a fetch that never answers is aborted at timeoutMs and returns failed', async () => {
    const log = vi.fn();
    const fetchImpl: CairnFetch = (_url, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(new Error('aborted')));
    });
    const result = await publishReleaseNotesToCairn({ ...base(), fetchImpl, log, timeoutMs: 20 });
    expect(result).toEqual({ status: 'failed', url: null, reason: 'Timed out after 20ms' });
    expect(log).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['secret', { secret: '' }],
    ['projectId', { projectId: undefined }],
  ])('a missing %s returns skipped with no fetch', async (_name, override) => {
    const log = vi.fn();
    const fetchImpl = vi.fn<CairnFetch>();
    const result = await publishReleaseNotesToCairn({ ...base(), ...override, fetchImpl, log });
    expect(result.status).toBe('skipped');
    expect(result.url).toBeNull();
    expect(result.reason).toBeTruthy();
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledTimes(1);
  });

  test('a build error returns failed without fetching', async () => {
    fs.rmSync(path.join(rootDir, 'docs', 'patch-notes', 'releases', '1.0.1.md'));
    const log = vi.fn();
    const fetchImpl = vi.fn<CairnFetch>();
    const result = await publishReleaseNotesToCairn({ ...base(), fetchImpl, log });
    expect(result.status).toBe('failed');
    expect(result.url).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledTimes(1);
  });
});
