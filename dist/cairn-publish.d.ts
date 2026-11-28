import type { ReleaseKitConfig } from './config';
import type { ReleaseArtifactV1 } from './publish';
export declare const DEFAULT_CAIRN_RELEASE_NOTES_ENDPOINT = "https://cairn.andrewvpopov.com/api/webhooks/release-notes";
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
export type CairnFetch = (url: string, init: {
    method: 'POST';
    headers: Record<string, string>;
    body: string;
    signal: AbortSignal;
}) => Promise<CairnFetchResponse>;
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
export declare function buildDeployedReleaseArtifact(config: ReleaseKitConfig, revision: string): ReleaseArtifactV1;
export declare function deriveCairnReleaseNotesSecret(master: string, projectId: string): string;
export declare function publishReleaseNotesToCairn(options: PublishReleaseNotesToCairnOptions): Promise<CairnReleaseNotesResult>;
