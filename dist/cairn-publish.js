"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.DEFAULT_CAIRN_RELEASE_NOTES_ENDPOINT = void 0;
exports.buildDeployedReleaseArtifact = buildDeployedReleaseArtifact;
exports.deriveCairnReleaseNotesSecret = deriveCairnReleaseNotesSecret;
exports.publishReleaseNotesToCairn = publishReleaseNotesToCairn;
const node_crypto_1 = require("node:crypto");
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const config_1 = require("./config");
const fragments_1 = require("./fragments");
const publish_1 = require("./publish");
const render_1 = require("./render");
exports.DEFAULT_CAIRN_RELEASE_NOTES_ENDPOINT = 'https://cairn.andrewvpopov.com/api/webhooks/release-notes';
function buildDeployedReleaseArtifact(config, revision) {
    const version = (0, publish_1.resolveVersion)(config);
    const { releasesDir, archiveDir } = (0, config_1.resolvePaths)(config);
    const releasePath = node_path_1.default.join(releasesDir, config.versionStrategy.releaseFileName(version));
    const archivedFragments = node_path_1.default.join(archiveDir, version);
    const fragmentCount = node_fs_1.default.existsSync(archivedFragments) ? node_fs_1.default.readdirSync(archivedFragments).filter(fragments_1.isFragmentFile).length : 0;
    const { date } = (0, render_1.parseReleaseSummary)(config, releasePath);
    return (0, publish_1.createReleaseArtifactV1)(config, { version, releasePath, content: node_fs_1.default.readFileSync(releasePath, 'utf8'), date, fragmentCount }, revision);
}
function deriveCairnReleaseNotesSecret(master, projectId) {
    return (0, node_crypto_1.createHmac)('sha256', master).update(`release-notes:${projectId}`).digest('hex');
}
function errorMessage(error) {
    return error instanceof Error ? error.message : String(error);
}
async function readBody(response) {
    try {
        return (await response.json()) ?? {};
    }
    catch {
        return {};
    }
}
function outcomeFor(status, body) {
    const url = body.data?.url ?? null;
    if (status === 201)
        return { status: 'imported', url };
    if (status === 200)
        return { status: 'unchanged', url };
    const reason = body.data?.reason ?? body.error?.message;
    if (status === 422)
        return { status: 'rejected', url: null, reason: reason ?? 'Cairn rejected the release notes' };
    return { status: 'failed', url: null, reason: reason ? `Cairn responded ${status}: ${reason}` : `Cairn responded ${status}` };
}
async function publishReleaseNotesToCairn(options) {
    const { config, revision, projectId, secret } = options;
    const endpoint = options.endpoint ?? exports.DEFAULT_CAIRN_RELEASE_NOTES_ENDPOINT;
    const fetchImpl = options.fetchImpl ?? globalThis.fetch;
    const log = options.log ?? console.warn;
    const timeoutMs = options.timeoutMs ?? 15000;
    const finish = (result) => {
        if (result.reason && result.status !== 'imported' && result.status !== 'unchanged') {
            log(`Cairn release notes ${result.status}: ${result.reason}`);
        }
        return result;
    };
    if (!projectId || !secret) {
        const missing = [!projectId && 'projectId', !secret && 'secret'].filter(Boolean).join(' and ');
        return finish({ status: 'skipped', url: null, reason: `Missing ${missing}; not publishing release notes to Cairn` });
    }
    let body;
    try {
        body = JSON.stringify({ projectId, revision, releaseNotes: buildDeployedReleaseArtifact(config, revision) });
    }
    catch (error) {
        return finish({ status: 'failed', url: null, reason: `Could not build the release notes: ${errorMessage(error)}` });
    }
    const signature = (0, node_crypto_1.createHmac)('sha256', secret).update(body).digest('hex');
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
    }
    catch (error) {
        const reason = controller.signal.aborted ? `Timed out after ${timeoutMs}ms` : errorMessage(error);
        return finish({ status: 'failed', url: null, reason });
    }
    finally {
        clearTimeout(timer);
    }
}
