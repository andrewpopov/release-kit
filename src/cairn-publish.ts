import { createHmac } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { ReleaseKitConfig } from './config';
import { resolvePaths } from './config';
import { isFragmentFile } from './fragments';
import { createReleaseArtifactV1, resolveVersion } from './publish';
import type { ReleaseArtifactV1 } from './publish';
import { parseReleaseSummary } from './render';

export const DEFAULT_CAIRN_RELEASE_NOTES_ENDPOINT = 'https://cairn.andrewvpopov.com/api/webhooks/release-notes';

export type CairnReleaseNotesStatus = 'imported' | 'unchanged' | 'rejected' | 'skipped' | 'failed';

export interface CairnReleaseNotesResult {
  status: CairnReleaseNotesStatus;
  url: string | null;
  reason?: string;
}

export interface CairnFetchResponse {
  status: number;
  json(): Promise<unknown>;
}

export type CairnFetch = (
  url: string,
  init: { method: 'POST'; headers: Record<string, string>; body: string; signal: AbortSignal },
) => Promise<CairnFetchResponse>;

export interface PublishReleaseNotesToCairnOptions {
  config: ReleaseKitConfig;
  revision: string;
  projectId?: string;
  /** The per-project secret; see `deriveCairnReleaseNotesSecret`. */
  secret?: string;
  endpoint?: string;
  fetchImpl?: CairnFetch;
  log?: (message: string) => void;
  timeoutMs?: number;
}

interface CairnResponseData {
  reason?: string;
  url?: string;
}

interface CairnResponseBody {
  data?: CairnResponseData;
  error?: { message?: string };
}

export function buildDeployedReleaseArtifact(config: ReleaseKitConfig, revision: string): ReleaseArtifactV1 {
  const version = resolveVersion(config);
  const { releasesDir, archiveDir } = resolvePaths(config);
  const releasePath = path.join(releasesDir, config.versionStrategy.releaseFileName(version));
  const archivedFragments = path.join(archiveDir, version);
  const fragmentCount = fs.existsSync(archivedFragments) ? fs.readdirSync(archivedFragments).filter(isFragmentFile).length : 0;
  const { date } = parseReleaseSummary(config, releasePath);
  return createReleaseArtifactV1(config, { version, releasePath, content: fs.readFileSync(releasePath, 'utf8'), date, fragmentCount }, revision);
}

export function deriveCairnReleaseNotesSecret(master: string, projectId: string): string {
  return createHmac('sha256', master).update(`release-notes:${projectId}`).digest('hex');
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function readBody(response: CairnFetchResponse): Promise<CairnResponseBody> {
  try {
    return ((await response.json()) as CairnResponseBody | null) ?? {};
  } catch {
    return {};
  }
}

function outcomeFor(status: number, body: CairnResponseBody): CairnReleaseNotesResult {
  const url = body.data?.url ?? null;
  if (status === 201) return { status: 'imported', url };
  if (status === 200) return { status: 'unchanged', url };
  const reason = body.data?.reason ?? body.error?.message;
  if (status === 422) return { status: 'rejected', url: null, reason: reason ?? 'Cairn rejected the release notes' };
  return { status: 'failed', url: null, reason: reason ? `Cairn responded ${status}: ${reason}` : `Cairn responded ${status}` };
}

export async function publishReleaseNotesToCairn(options: PublishReleaseNotesToCairnOptions): Promise<CairnReleaseNotesResult> {
  const { config, revision, projectId, secret } = options;
  const endpoint = options.endpoint ?? DEFAULT_CAIRN_RELEASE_NOTES_ENDPOINT;
  const fetchImpl = options.fetchImpl ?? (globalThis.fetch as unknown as CairnFetch);
  const log = options.log ?? console.warn;
  const timeoutMs = options.timeoutMs ?? 15000;

  const finish = (result: CairnReleaseNotesResult): CairnReleaseNotesResult => {
    if (result.reason && result.status !== 'imported' && result.status !== 'unchanged') {
      log(`Cairn release notes ${result.status}: ${result.reason}`);
    }
    return result;
  };

  if (!projectId || !secret) {
    const missing = [!projectId && 'projectId', !secret && 'secret'].filter(Boolean).join(' and ');
    return finish({ status: 'skipped', url: null, reason: `Missing ${missing}; not publishing release notes to Cairn` });
  }

  let body: string;
  try {
    body = JSON.stringify({ projectId, revision, releaseNotes: buildDeployedReleaseArtifact(config, revision) });
  } catch (error) {
    return finish({ status: 'failed', url: null, reason: `Could not build the release notes: ${errorMessage(error)}` });
  }

  const signature = createHmac('sha256', secret).update(body).digest('hex');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-hub-signature-256': `sha256=${signature}` },
      body,
      signal: controller.signal,
    });
    return finish(outcomeFor(response.status, await readBody(response)));
  } catch (error) {
    const reason = controller.signal.aborted ? `Timed out after ${timeoutMs}ms` : errorMessage(error);
    return finish({ status: 'failed', url: null, reason });
  } finally {
    clearTimeout(timer);
  }
}
