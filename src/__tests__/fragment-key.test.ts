// Fragment frontmatter key: the writer writes `change:`, the reader accepts `change:` or the legacy `kind:`.
// Every fragment here is literal text, so the writer and the reader are tested apart.

import { afterEach, describe, expect, test, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { collectFragments, writeNewFragment } from '../fragments';
import { cutRelease, nextVersion } from '../publish';
import type { ReleaseKitConfig } from '../config';
import { stableSemver } from '../version';
import { npmPackage } from '../manifest';
import { changelogTarget } from '../notes-target';

const roots: string[] = [];

afterEach(() => {
  vi.restoreAllMocks();
  for (const root of roots.splice(0)) {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

function makeRoot(): string {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'release-kit-fragment-key-'));
  roots.push(rootDir);
  fs.mkdirSync(path.join(rootDir, 'docs', 'patch-notes', 'unreleased'), { recursive: true });
  fs.writeFileSync(
    path.join(rootDir, 'package.json'),
    `${JSON.stringify({ name: 'stable-app', version: '0.8.0' }, null, 2)}\n`,
    'utf8',
  );
  return rootDir;
}

function makeConfig(rootDir: string): ReleaseKitConfig {
  return {
    productName: 'Stable App',
    stage: 'stable',
    rootDir,
    paths: {
      notesDir: 'docs/patch-notes',
      indexPath: 'docs/PATCH_NOTES.md',
    },
    kinds: [
      { id: 'breaking', heading: 'Breaking' },
      { id: 'added', heading: 'Added' },
      { id: 'fixed', heading: 'Fixed' },
    ],
    versionStrategy: stableSemver(),
    manifest: npmPackage(),
    hygiene: {
      baseRef: 'origin/master',
      relevantPrefixes: [],
      relevantFiles: [],
      relevantScriptPrefixes: [],
      relevantDocFiles: [],
      noteCommandHelp: 'npm run release:note',
      publishCommandHelp: 'npm run release:publish',
    },
    titleTemplate: '# {productName} {version}',
    versionLabel: 'Version',
    currentVersionLabel: 'Current version',
    fragmentBodyPlaceholder: 'Describe the change in one short paragraph before publishing.',
    releaseNoteIntroTemplate: 'Notes gathered from `{notesDir}/unreleased/`.',
    indexIntroTemplate: 'Notes gathered from `{notesDir}/unreleased/*.md`.',
    notesTarget: changelogTarget(),
  };
}

function writeFragmentText(rootDir: string, fileName: string, frontMatterLines: string[], body = 'Body text for the fragment.'): void {
  fs.writeFileSync(
    path.join(rootDir, 'docs', 'patch-notes', 'unreleased', fileName),
    ['---', ...frontMatterLines, '---', '', body, ''].join('\n'),
    'utf8',
  );
}

function setup(frontMatterLines: string[]): ReleaseKitConfig {
  const rootDir = makeRoot();
  writeFragmentText(rootDir, 'one.md', frontMatterLines);
  return makeConfig(rootDir);
}

describe('fragment key: reader', () => {
  test('a: a change: fragment parses into Fragment.kind', () => {
    const config = setup(['change: added', 'summary: Thing']);
    expect(collectFragments(config)[0].kind).toBe('added');
  });

  test('b: a legacy kind: fragment parses', () => {
    const config = setup(['kind: fixed', 'summary: Thing']);
    expect(collectFragments(config)[0].kind).toBe('fixed');
  });

  test('c: change wins over kind in either line order', () => {
    const kindFirst = setup(['kind: fixed', 'change: added', 'summary: Thing']);
    expect(collectFragments(kindFirst)[0].kind).toBe('added');
    const changeFirst = setup(['change: added', 'kind: fixed', 'summary: Thing']);
    expect(collectFragments(changeFirst)[0].kind).toBe('added');
  });

  test('d: an invalid change: value throws and does not fall back to kind:', () => {
    const config = setup(['change: nope', 'kind: fixed', 'summary: Thing']);
    expect(() => collectFragments(config)).toThrow(/has change "nope"/);
  });

  test('e: an empty change: line throws and does not fall back to kind:', () => {
    const config = setup(['change:', 'kind: fixed', 'summary: Thing']);
    expect(() => collectFragments(config)).toThrow(/has change ""/);
  });

  test('f: a missing key or a wrong-case legacy value says change, never kind', () => {
    const neither = setup(['summary: Thing']);
    expect(() => collectFragments(neither)).toThrow(/has change ""/);
    expect(() => collectFragments(neither)).not.toThrow(/has kind/);
    const wrongCase = setup(['kind: Fixed', 'summary: Thing']);
    expect(() => collectFragments(wrongCase)).toThrow(/has change "Fixed"/);
    expect(() => collectFragments(wrongCase)).not.toThrow(/has kind/);
  });

  test('j: a valid change: with no summary keeps the missing-summary message', () => {
    const config = setup(['change: added']);
    expect(() => collectFragments(config)).toThrow(/is missing a summary\./);
  });
});

describe('fragment key: writer', () => {
  test('g: writeNewFragment writes change: and refuses an unknown id', () => {
    const config = makeConfig(makeRoot());
    const filePath = writeNewFragment(config, { kind: 'added', slug: 'x', summary: 'X' });
    expect(path.basename(filePath)).toBe('added-x.md');
    const text = fs.readFileSync(filePath, 'utf8');
    expect(text.startsWith('---\nchange: added\nsummary: X\n---\n')).toBe(true);
    expect(text).not.toMatch(/^kind:/m);
    expect(() => writeNewFragment(config, { kind: 'nope', slug: 'x', summary: 'X' })).toThrow(/Unknown change "nope"/);
  });
});

describe('fragment key: version selection and cut with mixed keys', () => {
  test('h: nextVersion reads the bump level across both keys', () => {
    const mixed = makeRoot();
    writeFragmentText(mixed, 'a.md', ['change: added', 'summary: A']);
    writeFragmentText(mixed, 'b.md', ['kind: fixed', 'summary: B']);
    expect(nextVersion(makeConfig(mixed))).toBe('0.9.0');

    const swapped = makeRoot();
    writeFragmentText(swapped, 'a.md', ['kind: added', 'summary: A']);
    writeFragmentText(swapped, 'b.md', ['change: fixed', 'summary: B']);
    expect(nextVersion(makeConfig(swapped))).toBe('0.9.0');

    const lone = makeRoot();
    writeFragmentText(lone, 'a.md', ['change: fixed', 'summary: A']);
    expect(nextVersion(makeConfig(lone))).toBe('0.8.1');
  });

  test('i: a mixed-key cut archives both fragments byte-for-byte and never reads another version archive', () => {
    const rootDir = makeRoot();
    const notesDir = path.join(rootDir, 'docs', 'patch-notes');
    const oldArchive = path.join(notesDir, 'archive', '0.7.0');
    fs.mkdirSync(oldArchive, { recursive: true });
    const oldBytes = '---\nkind: fixed\nsummary: Old\n---\n\nOld body.\n';
    const brokenBytes = 'no frontmatter here\n';
    fs.writeFileSync(path.join(oldArchive, 'old.md'), oldBytes, 'utf8');
    fs.writeFileSync(path.join(oldArchive, 'broken.md'), brokenBytes, 'utf8');

    writeFragmentText(rootDir, 'added-a.md', ['change: added', 'summary: Added thing']);
    writeFragmentText(rootDir, 'fixed-b.md', ['kind: fixed', 'summary: Fixed thing']);
    const unreleased = path.join(notesDir, 'unreleased');
    const recorded = {
      'added-a.md': fs.readFileSync(path.join(unreleased, 'added-a.md')),
      'fixed-b.md': fs.readFileSync(path.join(unreleased, 'fixed-b.md')),
    };

    const config = makeConfig(rootDir);
    const realRead = fs.readFileSync;
    const readPaths: string[] = [];
    const spy = vi.spyOn(fs, 'readFileSync').mockImplementation(((file: fs.PathOrFileDescriptor, ...rest: unknown[]) => {
      readPaths.push(String(file));
      return (realRead as (...args: unknown[]) => unknown)(file, ...rest);
    }) as typeof fs.readFileSync);
    try {
      cutRelease(config, { date: '2026-07-16' });
    } finally {
      spy.mockRestore();
    }

    expect(readPaths.length).toBeGreaterThan(0);
    const oldArchiveReads = readPaths.filter((file) => path.resolve(file).startsWith(`${oldArchive}${path.sep}`));
    expect(oldArchiveReads).toEqual([]);
    expect(fs.readFileSync(path.join(rootDir, 'CHANGELOG.md'), 'utf8')).toMatch(/0\.9\.0[\s\S]*Added thing[\s\S]*Fixed thing/);
    const archived = path.join(notesDir, 'archive', '0.9.0');
    expect(fs.readFileSync(path.join(archived, 'added-a.md')).equals(recorded['added-a.md'])).toBe(true);
    expect(fs.readFileSync(path.join(archived, 'fixed-b.md')).equals(recorded['fixed-b.md'])).toBe(true);
    expect(fs.readFileSync(path.join(archived, 'fixed-b.md'), 'utf8')).toMatch(/^---\nkind: fixed\n/);
    expect(fs.readFileSync(path.join(oldArchive, 'old.md'), 'utf8')).toBe(oldBytes);
    expect(fs.readFileSync(path.join(oldArchive, 'broken.md'), 'utf8')).toBe(brokenBytes);
  });
});
