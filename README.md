# @andrewpopov/release-kit

A reusable release/patch-note toolkit for Node.js projects. You describe
each change as a small markdown fragment with front-matter; release-kit
compiles the fragments into versioned release notes, bumps the version,
maintains an index, and enforces via a release-hygiene check that
release-relevant code changes ship with a patch-note artifact. The package
owns the **mechanics**; each consuming project supplies its own **policy**
(paths, valid kinds, wording, version strategy, version-manifest adapter)
via a small `ReleaseKitConfig`. It has **zero runtime dependencies**:
front-matter parsing and semver math are hand-rolled.

Extracted from the release tooling of
[rouge](https://github.com/andrewpopov/rouge), a game project whose scripts
(`scripts/lib/release-notes-core.js`, `cut-release.js`,
`check-release-hygiene.js`, `release-notes.js`) this package generalizes —
see `docs/ops/REUSABLE_VERSIONING_SYSTEM.md` in that repo for the design
rationale.

## Install

This package is distributed via GitHub tags (not npm):

```bash
npm install github:andrewpopov/release-kit#v0.9.0
```

## Quick start

Add a `docs/patch-notes/unreleased/*.md` fragment convention to your repo,
then write a `release-kit.config.js` at your repo root:

```js
// release-kit.config.js
const { defineConfig, stableSemver, npmPackage } = require('@andrewpopov/release-kit');

module.exports = defineConfig({
  productName: 'My Product',
  stage: 'stable',
  rootDir: __dirname,
  paths: {
    notesDir: 'docs/patch-notes',
    indexPath: 'docs/PATCH_NOTES.md',
  },
  kinds: [
    { id: 'highlight', heading: 'Highlights' },
    { id: 'feature', heading: 'Features' },
    { id: 'fix', heading: 'Fixes' },
    { id: 'ops', heading: 'Operations' },
  ],
  versionStrategy: stableSemver({ versionLabel: 'Product version' }),
  manifest: npmPackage(),
  hygiene: {
    baseRef: 'origin/main',
    relevantPrefixes: ['src/', 'prisma/'],
    relevantFiles: ['package.json', 'package-lock.json'],
    relevantScriptPrefixes: ['scripts/release-'],
    relevantDocFiles: ['docs/PATCH_NOTES.md'],
    noteCommandHelp: 'npm run release:note -- --kind feature --slug short-slug --summary "User-facing summary"',
    publishCommandHelp: 'npm run release:publish',
  },
  titleTemplate: '# {productName} {version} Patch Notes',
  versionLabel: 'Product version',
  currentVersionLabel: 'Current product version',
  fragmentBodyPlaceholder: 'Describe the user-facing impact in one short paragraph before publishing.',
  releaseNoteIntroTemplate: 'These notes are gathered from the release fragments in `{notesDir}/unreleased/`.',
  indexIntroTemplate: 'Patch notes are gathered from `{notesDir}/unreleased/*.md` and published with `{publishCommand}`.',
});
```

Wire repo scripts around the CLI:

```json
{
  "scripts": {
    "release:note": "release-kit note",
    "release:notes": "release-kit notes",
    "release:bump": "release-kit bump",
    "release:publish": "release-kit publish",
    "release:cut": "release-kit cut",
    "release:check": "release-kit check",
    "release:hygiene": "release-kit hygiene"
  }
}
```

## CLI

Eight verbs:

```bash
release-kit note --kind feature --slug town-flow --summary "Town flow polish"
release-kit notes                              # preview the current-version release note
release-kit bump [--version 0.2.0-alpha.0]     # bump the manifest version
release-kit publish [--force] [--allow-empty]  # publish fragments into a release file
release-kit cut [--force] [--allow-empty]      # bump + publish + validate in one step
release-kit check                              # validate the current release state
release-kit hygiene [--base origin/main] [--allow-missing-history]  # fail if release-relevant changes lack a patch note
release-kit verify-bins [--tarball <path>]     # assert every package.json#bin is executable in the packed tarball
```

Common flags: `--root <dir>`, `--version <v>`, `--date <YYYY-MM-DD>`,
`--commit <sha>`, `--kind`/`--slug`/`--summary` (for `note`), `--base` /
`--allow-missing-history` (for `hygiene`), `--tarball` (for `verify-bins`),
`--force`, `--allow-empty`, `--json` (emit the validated `ReleaseArtifactV1` for
`publish`/`cut`), `--help`.

## Release hygiene fails CLOSED on a git failure

`hygiene` computes the changed-file set from git. If it can't — the `git`
binary is missing, the directory isn't a git repository, the configured
`baseRef` doesn't resolve, or there isn't enough history to compute a diff
against it (the classic shallow-CI-checkout shape: most providers default to
a shallow clone) — the gate throws instead of silently reporting "no changes
detected". A gate that reports success when it couldn't run is worse than no
gate; treating an empty diff as "no changes" would make broken git
indistinguishable from a genuinely clean tree.

Each failure throws a `HygieneGitError` with a `kind` and an actionable
`message` naming the fix:

| `kind` | Meaning | Fix |
| --- | --- | --- |
| `git-unavailable` | `git` isn't on PATH | Install git / add it to PATH |
| `not-a-git-repo` | The directory has no `.git` history | Run from a real git checkout |
| `base-ref-not-found` | `baseRef` doesn't resolve (bad name, or never fetched into this checkout) | Verify the ref, or fetch it — a shallow CI checkout usually fetches only the current branch |
| `insufficient-history` | Both refs exist but share no common commit in this checkout | Fetch full history, e.g. `actions/checkout` with `fetch-depth: 0`, or `git fetch --unshallow` |
| `git-command-failed` | A git invocation failed some other way — including `merge-base` being killed by a signal, timing out, or a corrupt repository | Investigate the underlying git failure directly; this is never a missing-history problem |

**This is a behavior change**: a `release:hygiene` run that used to silently
pass with an unreachable `baseRef` (checking nothing) now fails the build.
The fix in almost every case is `fetch-depth: 0` (or fetching the base ref)
in CI. If a consumer's CI genuinely cannot supply more history, set
`hygiene.allowMissingHistory: true` in `release-kit.config.js` (or pass
`--allow-missing-history`) — this is an **explicit, opt-in** escape hatch,
never the default: it downgrades ONLY a `base-ref-not-found` or
`insufficient-history` failure to a working-tree-only check and prints a loud
warning naming the reduced coverage, rather than failing or passing silently.
It does NOT rescue `git-unavailable`/`not-a-git-repo`/`git-command-failed` —
the first two can't compute any diff at all, base-ref or otherwise, and the
third means `merge-base` failed in some unrecognized way (a hung/killed/timed-out
process, repo corruption, etc.) rather than cleanly rejecting the ref — never a
missing-history problem, so it always fails closed regardless of this setting.

## Fragment format

```markdown
---
change: feature
summary: Town flow polish
---

Improved reward pacing after elite fights so the next choice is easier to scan.
```

`change` must be one of `config.kinds[].id`. A fragment written before 0.9.0
with `kind:` still reads, and `change` wins when both keys are present. The
built-in commands read the key only from `{notesDir}/unreleased/` (a fragment a
cut has archived keeps the key it was written with). A consumer calling the
exported `parseFrontMatter` itself gets the raw keys and must accept `change`
and the legacy `kind`; `Fragment.kind` from `parseFragment` and
`collectFragments` is stable. Fragments live under `{notesDir}/unreleased/*.md`
(any `.md` file except `README.md` and files starting with `_`).

## Release artifacts

```text
docs/
  PATCH_NOTES.md
  patch-notes/
    unreleased/
      feature-town-flow.md
    releases/
      0.1.0-alpha.1.md
    archive/
      0.1.0-alpha.1/
        feature-town-flow.md
```

`cut` bumps the manifest version, publishes `unreleased/*.md` into
`releases/<version>.md`, copies the consumed fragments into
`archive/<version>/`, deletes them from `unreleased/`, refreshes the index,
and validates the result.

The happy-path write order (bump → publish → validate) matches the original
rouge tooling. `cutRelease` is **transactional**: it snapshots every file the
cut can touch — the manifest and the notes target's output plus the
fragments it archives — before the first write, and rolls all of them back,
byte-for-byte, if bump, publish, archive, or the final validation fails.
Archived fragments are moved back to their original `unreleased/` location on
rollback, not merely copied. A rollback failure is appended to (never
replaces) the error that triggered it, so a broken rollback can't hide the
real problem. Both built-in `VersionManifestAdapter`/`ReleaseNotesTarget`
implementations support this; a custom adapter/target that doesn't implement
the optional `snapshot` method is skipped — the rest of the cut still rolls
back, just not that piece.

### `ReleaseArtifactV1`

`publish --json` and `cut --json` (and the `createReleaseArtifactV1(config,
result, commit?)` function) emit a deterministic, transport-neutral
descriptor of the release just produced — built only after `validateReleaseState`
confirms it, never before:

```ts
interface ReleaseArtifactV1 {
  schemaVersion: 1;
  product: string;
  repository: string;
  version: string;
  commit: string;
  date: string;
  renderedNotes: string;
  notesDigest: string; // sha256 of renderedNotes
  artifactRef: string; // releasePath, relative to rootDir
  fragmentCount: number;
}
```

`renderedNotes`/`date` come from the notes target itself — `publish` returns
`{ releasePath, content, date }`, and the artifact uses `content`/`date`
verbatim rather than re-reading and re-parsing `releasePath`. This matters
because a target's on-disk file isn't always scoped to one release:
`changelogTarget()`'s `releasePath` is the whole, cumulative `CHANGELOG.md`,
so `content` is specifically THIS version's section (never the full file),
and `date` is the date `publish` actually rendered with (never derived from a
`Release date:` line that a flat changelog section doesn't have). A custom
`ReleaseNotesTarget` must return both fields for its artifacts to be valid.

`product`/`repository` come from `config.manifest.readArtifactMetadata?.(rootDir)`
— an optional method on `VersionManifestAdapter` — falling back to
`config.productName`/`rootDir` when the adapter doesn't implement it or omits
a field. `createReleaseArtifactV1` never reads a manifest file directly, so a
consumer with a custom (non-npm) manifest adapter and no `package.json` at
the root can still produce a valid artifact. `npmPackage()` implements
`readArtifactMetadata` by reading `name`/`repository` off `package.json`.

## Publishing notes to Cairn

`publishReleaseNotesToCairn` sends the deployed version's `ReleaseArtifactV1`
to Cairn's release-notes webhook and returns the page URL. It never throws:
a missing secret, a build error, a timeout, a 401/5xx or a 422 rejection comes
back as a status plus a logged reason, so the Discord announcement still posts.

```ts
import { publishReleaseNotesToCairn, announceReleaseToDiscord } from '@andrewpopov/release-kit';

// deploy-kit deliveryEvent hook: the event arrives on stdin
const { revision } = JSON.parse(await readStdin());
const notes = await publishReleaseNotesToCairn({
  config,
  revision,
  projectId: process.env.CAIRN_PROJECT_ID,
  secret: process.env.CAIRN_RELEASE_NOTES_SECRET,
});
await announceReleaseToDiscord({ /* ... */ releaseUrl: notes.url ?? undefined });
```

The result is `{ status: 'imported' | 'unchanged' | 'rejected' | 'skipped' | 'failed',
url: string | null, reason?: string }`: 201 is `imported`, 200 `unchanged`, 422
`rejected`, and no project id or secret is `skipped` with no network call.
`secret` is the per-project secret, `hex(HMAC_SHA256(master, 'release-notes:' + projectId))`;
the helper uses what it is given. `deriveCairnReleaseNotesSecret(master, projectId)`
computes it for operators and tests. `buildDeployedReleaseArtifact(config, revision)`
builds the artifact from the current version's release file and archived fragments.
Options `endpoint`, `fetchImpl`, `log` and `timeoutMs` (default 15000) are overridable.

## Dated notes and the signed-in app page

Keep full release notes in Git, one dated Markdown file per release. Add
`history: { repository: 'owner/app', notesBaseUrl: 'https://app.example/releases' }`
to the release config. Unless `notesTarget` is explicitly set, normal `cut` and
`publish` now use `datedNotesTarget`: they write
`{notesDir}/releases/YYYY-MM-DD-<version>.md`, archive the fragments and update
the Markdown index. Existing files cannot be overwritten. The brief summary is
derived from fragment summaries and capped at 360 characters; edit it in the
release PR when a shorter editorial summary is clearer.

For a dated target, `release-kit check` refuses a candidate with unreleased
fragments, even if its current version was announced before. Run it before the
release candidate's full verification. Cut and commit notes before qualifying
the candidate; never change notes or versions on a verified deployment target.

Each file has front matter (`version`, `commit`, `releasedAt`, `summary`) and
the complete Markdown body. `writeDatedReleaseNotes(directory, record)` creates
the same format for apps that publish dated updates without a semver cut.
Commit notes through the repository's normal PR path. Runtime reads never write.

`createFileReleaseNotesReader({ directory, repository, product })` provides
`list(repository, { page, pageSize })` and `get(repository, id)`. It reads the
deployed checkout, ignores readmes and unreleased drafts, refuses malformed
files and symlinks, and returns deterministic newest-first history. For static
hosts, `readDatedReleaseNotes` builds the same data at build time. Apps own the
API and must require a live session for both list and detail, allowing every
signed-in user regardless of role. Expose the page outside `/admin`, using
admin-kit's `ReleaseNotesPanel`, and preserve a detail link through sign-in.

`buildReleaseNotification(record, notesBaseUrl)` returns only
`{ title, summary, url }` for any webhook transport. For Discord, wire
`announceDatedReleaseToDiscord({ config, event })` into the deployed app's
delivery hook. It accepts only a successful deployment, reads the latest dated
file from that checkout, posts a short summary plus the full-notes link, and
records that dated release ID in the announce-once ledger. It uses the file's
summary with no AI API call. Only `DISCORD_RELEASE_WEBHOOK` is used; missing
configuration skips the announcement. Set `RELEASE_ANNOUNCE_STATE` to durable
host storage. The generic deployment delivery-event payload stays unchanged.

`buildDiscordReleasePayload` also caps summaries at 360 characters and no
longer embeds the full work groups. Supply `releaseUrl` to include the link;
the optional field remains compatible with older callers during migration.

## Notes targets

Where a cut writes its notes is a pluggable seam. `config.notesTarget` selects
one; it defaults to `patchNotesDirTarget()` — the per-version
`releases/<version>.md` + `PATCH_NOTES.md` index model described above.

For a project that keeps a single flat `CHANGELOG.md` (for example one gated by
a CI `release-guard` that greps `^## <version>`), use `changelogTarget()`:

```js
const {
  defineConfig, stableSemver, npmPackage, changelogTarget,
} = require('@andrewpopov/release-kit');

module.exports = defineConfig({
  // ...productName, rootDir, kinds, hygiene, etc.
  paths: { notesDir: '.changes', indexPath: '.changes/INDEX.md' },
  versionStrategy: stableSemver(),
  manifest: npmPackage(),
  notesTarget: changelogTarget(),
  // changelogTarget({ changelogPath?: 'CHANGELOG.md', title?: 'Changelog', groupByKind?: false })
});
```

`cut` bumps the manifest, compiles `{notesDir}/unreleased/*.md` into a new
`## <version>` section prepended above the existing version sections (and below
any non-version preamble), archives the consumed fragments, and validates that
the `## <version>` heading is present. The new section is spliced in without
rewriting unrelated parts of the file; `indexPath` is unused by this target.

Both targets satisfy the same `ReleaseNotesTarget` interface (`publish`,
`validate`, `hasVersion`, and an optional `snapshot` for cut-rollback
support), so the `bump → publish → validate` cut flow is identical regardless
of output format. Write your own target to render release notes anywhere
else; implement `snapshot` too if you want `cutRelease` to roll it back on
failure. `publish` must return `{ releasePath, content, date }`: `content` is
the rendered notes for the version just published — scoped to that release
alone, even if `releasePath` is a file a target shares across versions — and
`date` is the date it rendered with. `createReleaseArtifactV1` (see
`ReleaseArtifactV1` above) uses those two fields verbatim.

## The config seam (`ReleaseKitConfig`)

Every product-specific detail (product name, paths, valid kinds, hygiene
classification lists, title/intro wording, version strategy, manifest
adapter) is config. The mechanics — fragment parsing, rendering, publish
ordering, git-diff collection — are generic.

The release-note **title line** is a single template string (e.g.
`"# {productName} {version} Patch Notes"`) that drives BOTH the renderer and
the historical-file parser (via a regex built from the same template), so
they can never drift apart — the test suite proves a package configured
with `productName: "Angel Snack"` parses rouge's real historical release
files unchanged.

### `installFromGit`

Set `installFromGit: true` in the config to make `release:check` fail when
`package.json` would make npm run a full install (devDependencies included)
inside this package whenever a consumer installs it from a `github:` pin.
npm's pacote does that for any of `scripts.prepare`, `scripts.build`,
`scripts.prepack`, `scripts.install`, `scripts.preinstall`,
`scripts.postinstall`, or a `workspaces` field (the list is exported as
`GIT_INSTALL_TRIGGERS` in `publish.ts`). Rename the script (e.g. `compile`)
and commit `dist/`. Off by default.

### `VersionStrategy`

```ts
interface VersionStrategy {
  assert(version: string): void;
  next(version: string): string;
  compareDesc(a: ReleaseSummary, b: ReleaseSummary): number;
  releaseFileName(version: string): string;
}
```

`alphaSemver({ versionLabel? })` supports `X.Y.Z-alpha.N` and increments only
`N`. `stableSemver({ versionLabel? })` supports `X.Y.Z`; automatic bumps
increment the patch component, while `bump --version` and `cut --version`
accept an explicit stable version for major or minor releases.

### `VersionManifestAdapter`

```ts
interface VersionManifestAdapter {
  readVersion(rootDir: string): string;
  writeVersion(rootDir: string, version: string): void;
  validateVersionSync?(rootDir: string, version: string): string[];
  snapshot?(rootDir: string): () => void;
  readArtifactMetadata?(rootDir: string): { product?: string; repository?: string };
}
```

`npmPackage({ packageFileName?, lockFileName? })` reads/writes
`package.json` (+ `package-lock.json` `packages[""].version` when present —
OPTIONAL-lockfile mode: a missing lockfile is not an error, so non-npm
consumers aren't blocked). It shape-validates a present lockfile BEFORE
writing `package.json`, so a malformed lockfile fails before either file is
touched, and it implements `snapshot` so `cutRelease` can roll a failed cut's
manifest changes back byte-for-byte. It also implements
`readArtifactMetadata` (`product`/`repository` from `package.json`'s `name`
and `repository` fields) for `createReleaseArtifactV1`; a custom adapter that
omits it (or a field of it) falls back to `config.productName`/`rootDir`
instead of release-kit reading a manifest file on its own.

## Reusable API

```ts
import {
  defineConfig, alphaSemver, stableSemver, npmPackage,
  parseFragment, collectFragments, writeNewFragment,
  renderReleaseNote, renderPatchNotesIndex, parseReleaseSummary,
  summarizeReleaseWork,
  generateAiReleaseSummary, announceReleaseToDiscord,
  createAnthropicReleaseSummaryGenerator,
  resolveVersion, nextVersion, bumpVersion,
  publishRelease, validateReleaseState, cutRelease, listReleaseSummaries,
  classifyReleaseHygiene, checkReleaseHygiene, collectChangedFiles,
  HygieneGitError,
  runCli,
} from '@andrewpopov/release-kit';
```

### Structured release-work summary

`summarizeReleaseWork(config, fragments)` turns the same validated fragments
used to render a release note into transport-neutral data. It preserves the
configured release-kind order, omits empty kinds, and normalizes each
fragment body exactly as the markdown renderer does. This lets a dashboard,
notification, or API describe the work in a release without parsing markdown.

```ts
const fragments = collectFragments(config);
const work = summarizeReleaseWork(config, fragments);
// { itemCount, groups: [{ kind, heading, items: [{ summary, description, fileName }] }] }
```

### AI summary and Discord announcement

Release-kit includes a zero-dependency Anthropic Messages API adapter and also
accepts any compatible injected AI generator. Capture fragments before
`cutRelease` consumes them, cut and validate the release, then announce it.
The webhook is called only after the explicit release step succeeds.

```ts
const fragments = collectFragments(config);
const result = cutRelease(config);
const generate = createAnthropicReleaseSummaryGenerator();

await announceReleaseToDiscord({
  config,
  version: result.version,
  fragments,
  webhookUrl: process.env.DISCORD_RELEASE_WEBHOOK,
  releaseUrl: `https://example.com/releases/${result.version}`,
  generate,
});
```

Set `ANTHROPIC_API_KEY` in the release process's secret environment. The
Anthropic adapter defaults to `claude-haiku-4-5`; pass `{ model }` or
`{ maxTokens }` when creating it to override those defaults. It calls the
Messages API directly with no runtime SDK dependency.

The announcement contains a short AI-written overview and the full-notes link.
Detailed change groups stay on the notes page. Discord limits are enforced, release-item text
is marked as untrusted in the model prompt, and webhook URLs must be HTTPS
Discord webhook endpoints. Keep the webhook and model credential in the
consumer's secret store; they do not belong in `ReleaseKitConfig`.

#### Announce-once

`announceReleaseToDiscord` posts a given `version` **at most once** by
default. This matters because deploy-kit's `deliveryEvent` hook — the usual
place consumers wire this call in — fires once per deploy, not once per
release; without announce-once, redeploying the same release re-posts the
same announcement to Discord every time. `announceReleaseToDiscord` now
tracks what it has already posted in a small on-disk ledger and skips a
version it recognizes:

```ts
const result = await announceReleaseToDiscord({ config, version, fragments, webhookUrl, generate });
if (result.skipped) {
  // { skipped: true, version, statePath } — already announced, nothing was posted.
} else {
  // { skipped: false, aiSummary, work, payload } — posted just now.
}
```

Options:

- `announceOnce` (default `true`) — set to `false` to always post,
  bypassing the ledger check entirely (the version is still recorded).
- `force` (default `false`) — post even if the version is already recorded
  as announced; equivalent to a one-off override without disabling
  announce-once for future calls.
- `stateFile` — an explicit path to the ledger file, taking priority over
  every other resolution source below.

The version is recorded **only after a successful post** — a failed webhook
call (a non-2xx response, a thrown fetch) never marks the version as
announced, so a later retry still posts. Ledger writes are best-effort: a
write failure is logged via `console.warn` and never throws, so a
filesystem hiccup can't fail an otherwise-successful deploy.

**Ledger path resolution.** `resolveAnnouncementStatePath(config, options?)`
picks the ledger file, first match wins:

1. `options.stateFile` passed to `announceReleaseToDiscord`.
2. the `RELEASE_ANNOUNCE_STATE` environment variable.
3. `config.paths.announcementStateFile` (a relative path, resolved against
   `config.rootDir`) — set this when you want the ledger to live at a fixed
   spot in your repo.
4. `DEPLOY_KIT_SHARED_DIR` + `/release-announcements.json` — deploy-kit sets
   this to point at `/srv/<app>/shared`, a directory that survives a
   release-dir swap.
5. a sibling `shared/` directory, probed one level up
   (`<rootDir>/../shared/release-announcements.json`) and then two levels up
   (`<rootDir>/../../shared/release-announcements.json`), first one that
   exists wins. deploy-kit's real releases layout is
   `/srv/<app>/releases/<stamp>/` with `shared/` a sibling of `releases/` —
   two levels up from a release's `rootDir`, which is the physical
   (symlink-resolved) path, not the `current` symlink itself. The one-level
   probe stays first for flatter layouts that put `shared/` directly beside
   the release directory.
6. `<rootDir>/.release-announcements.json` as a last resort. This one is
   **not durable**: it lives inside the release directory deploy-kit swaps
   out wholesale on every deploy, so recorded state does not survive across
   deploys. `resolveAnnouncementStatePath` reports this via
   `{ durable: false, source: 'fallback' }` in its return value.

**Namespacing by product.** Ledger entries are keyed on `version` *and*
`config.productName`, not version alone — two apps that happen to share a
ledger file (via `DEPLOY_KIT_SHARED_DIR` or the sibling-`shared/` fallback)
and both release e.g. `1.0.0` don't suppress each other. A ledger entry
written before namespacing existed has no `product` field; such a legacy
entry is treated as matching any product, so upgrading to a namespaced
build doesn't cause a spurious re-announce of whatever the legacy entry
already recorded.

**Ledger writes are atomic.** `recordAnnouncedVersion` writes to a temp
file in the same directory as the ledger and then renames it into place, so
a concurrent reader never observes a partially-written file.

**Residual race window (accepted, not fixed).** The has-announced check and
the record-write are not atomic *with each other* — there is no lock across
them. Two possible consequences: (a) two genuinely simultaneous deploys can
both pass the check before either records, and both post; (b) a crash or
process exit after Discord accepts the post but before
`recordAnnouncedVersion` runs causes one repost on the next deploy. This is
accepted as-is because deploys are serial in practice — deliberately no
locking has been added to close this window.

The lower-level ledger primitives (`readAnnouncedVersions`,
`hasAnnouncedVersion`, `recordAnnouncedVersion`) are also exported directly,
for a consumer that wants to inspect or manage the ledger outside of
`announceReleaseToDiscord`.

Most functions are deterministic and filesystem-light (given fragments +
an injected date/commit), which makes them easy to test in temporary
directories — see `src/__tests__/` in this repo for examples, including a
golden-parity test that diffs this package's output against rouge's real,
unmodified scripts.

## API

One library entry: `require('@andrewpopov/release-kit')` (`main: dist/index.js`, types `dist/index.d.ts`); there is no `exports` map. The `release-kit` bin is `dist/cli.js`. Every name below is exported from that entry. Defaults, thrown messages and side effects for each are in [`docs/reference/library.md`](./docs/reference/library.md).

### Config and paths

- `defineConfig(config: ReleaseKitConfig): ReleaseKitConfig`: identity helper for type inference in `release-kit.config.js`.
- `resolvePaths(config: Pick<ReleaseKitConfig, 'rootDir' | 'paths'>): ResolvedPaths`: absolute `notesDir`, `unreleasedDir`, `releasesDir`, `archiveDir`, `indexPath`.
- `notesDirPosix(config, ...segments: string[]): string`: POSIX join of `paths.notesDir` and the segments.
- `archiveDirPosix(config): string`: POSIX path of the archive directory.
- `releaseLinkPath(config, releaseFileName: string): string`: relative link from the index file to a release file.
- `renderTitle(config, version: string): string`: `titleTemplate` with `{productName}` and `{version}` filled.
- `titleRegExp(config): RegExp`: start-anchored regex parsing what `renderTitle` writes; `{version}` is the capture group.
- `applyTemplate(template: string, vars: Record<string, string>): string`: `{key}` substitution.

### Version strategies and manifest

- `alphaSemver(options?: AlphaSemverOptions): VersionStrategy`: `X.Y.Z-alpha.N`, bumps only `N`.
- `stableSemver(options?: StableSemverOptions): VersionStrategy`: `X.Y.Z`, bump from the fragments' highest kind, patch by default.
- `ALPHA_VERSION_RE`, `STABLE_VERSION_RE`: the two version regexes.
- `DEFAULT_KIND_BUMP`: `breaking` is `major`, `added` is `minor`; other ids are `patch`.
- `resolveBumpLevel(fragmentKindIds: string[], kinds: ReleaseKindDef[]): BumpLevel`: highest level, `patch` when empty; throws on an unknown declared level.
- `npmPackage(options?: NpmPackageOptions): VersionManifestAdapter`: reads and writes `package.json` and an optional `package-lock.json`.

### Fragments and rendering

- `parseFrontMatter(source: string, filePath?: string): ParsedFrontMatter`: flat `key: value` front matter; throws without a leading `---` block.
- `slugify(value): string`: lowercase dashed slug, at most 80 characters.
- `todayIso(now?: Date): string`: `YYYY-MM-DD`.
- `isFragmentFile(fileName: string): boolean`: `.md`, not `README.md`, not starting with `_`.
- `parseFragment(filePath, rootDir, config): Fragment`: validates change, summary, body; throws naming the file.
- `collectFragments(config): Fragment[]`: every unreleased fragment in configured kind order.
- `normalizeFragmentBody(body): string`: one-line text as rendered in notes.
- `writeNewFragment(config, options: WriteNewFragmentOptions): string`: scaffolds `<kind>-<slug>.md`, returns its path.
- `renderReleaseNote(config, options: RenderReleaseNoteOptions): string`: the markdown note for a version.
- `parseReleaseSummary(config, filePath: string): ReleaseSummary`: reads a published note's header.
- `renderPatchNotesIndex(config, releases: ReleaseSummary[], version: string): string`: the index file text.
- `summarizeReleaseWork(config, fragments: Fragment[]): ReleaseWorkSummary`: fragments grouped by kind for dashboards and notifications.

### Notes targets

- `patchNotesDirTarget(): ReleaseNotesTarget`: default; `releases/<version>.md` plus a generated index.
- `changelogTarget(options?: ChangelogTargetOptions): ReleaseNotesTarget`: one `CHANGELOG.md` with `## <version>` sections.
- `datedNotesTarget(repository: string): ReleaseNotesTarget`: dated, Git-reviewed files for the signed-in app page.

### Publish, cut and validate

- `resolveVersion(config, explicitVersion?): string`: explicit or current manifest version.
- `nextVersion(config, explicitVersion?): string`: explicit or the strategy's next version.
- `getGitShortSha(rootDir: string): string`: short HEAD sha, `""` if git fails.
- `bumpVersion(config, options?: BumpVersionOptions): BumpVersionResult`: writes the manifest version.
- `listReleaseSummaries(config): ReleaseSummary[]`: published notes, newest first.
- `updatePatchNotesIndex(config, version: string): void`: regenerates the index file.
- `publishRelease(config, options?: PublishReleaseOptions): PublishReleaseResult`: writes the notes and archives fragments.
- `validateReleaseState(config, explicitVersion?): ValidateReleaseStateResult`: `{ ok, errors, version }`.
- `cutRelease(config, options?: CutReleaseOptions): CutReleaseResult`: bump, publish, validate; rolls back on failure.
- `createReleaseArtifactV1(config, result: PublishReleaseResult, commit?: string): ReleaseArtifactV1`: transport-neutral release descriptor; validates first.

### Dated release notes

- `RELEASE_SUMMARY_MAX_CHARACTERS`: 360.
- `validateReleaseNotesRecord(value: unknown): ReleaseNotesRecord`: schema check; throws on a bad record.
- `readDatedReleaseNotes(options: ReleaseNotesFiles): ReleaseNotesRecord[]`: all dated notes, newest first.
- `createFileReleaseNotesReader(options: ReleaseNotesFiles): ReleaseNotesReader`: paged `get` and `list` over those files.
- `writeDatedReleaseNotes(directory: string, input: ReleaseNotesRecord): string`: writes one file, refuses different content for an existing id.
- `releaseNotesUrl(baseUrl: string, id: string): string`: stable link for a note id.
- `buildReleaseNotification(record: ReleaseNotesRecord, notesBaseUrl: string): ReleaseNotification`: title, bounded summary, link.
- `announceDatedReleaseToDiscord(options): Promise<{ posted: boolean; reason?: string; url?: string }>`: posts the newest dated note once; needs `config.history` and env `DISCORD_RELEASE_WEBHOOK`.

### Announcements

- `buildAiReleaseSummaryPrompt(config, work, { version, audience?, maxCharacters? }): AiReleaseSummaryRequest`: the model request.
- `generateAiReleaseSummary(config, work, options: GenerateAiReleaseSummaryOptions): Promise<string>`: calls the injected generator; throws on an empty reply.
- `buildDiscordReleasePayload(config, work, options: BuildDiscordReleasePayloadOptions): DiscordReleasePayload`: one embed, mentions disabled.
- `postReleaseToDiscord(options: PostReleaseToDiscordOptions): Promise<void>`: POSTs to an HTTPS discord.com webhook; throws on a non-OK reply.
- `announceReleaseToDiscord(options: AnnounceReleaseToDiscordOptions): Promise<ReleaseAnnouncementResult>`: summarize, post, record; skips an already announced version.
- `resolveAnnouncementStatePath(config, options?): AnnouncementStatePathResolution`: where the announce-once ledger lives.
- `readAnnouncedVersions(statePath: string): AnnouncedVersionsFile`: never throws; empty on any problem.
- `hasAnnouncedVersion(statePath, version, product?): boolean`: ledger lookup.
- `recordAnnouncedVersion(statePath, version, product?): void`: atomic write; warns and swallows a failure.
- `createAnthropicReleaseSummaryGenerator(options?: AnthropicReleaseSummaryOptions): AiReleaseSummaryGenerator`: Messages API transport, default model `claude-haiku-4-5`.
- `buildDeployedReleaseArtifact(config, revision: string): ReleaseArtifactV1`: artifact for the deployed revision.
- `deriveCairnReleaseNotesSecret(master: string, projectId: string): string`: per-project HMAC secret.
- `publishReleaseNotesToCairn(options: PublishReleaseNotesToCairnOptions): Promise<CairnReleaseNotesResult>`: signed POST; never throws.
- `DEFAULT_CAIRN_RELEASE_NOTES_ENDPOINT`: the default Cairn webhook URL.

### Hygiene

- `classifyReleaseHygiene(config, changedFiles: string[]): HygieneResult`: pure classification.
- `collectChangedFiles(rootDir: string, baseRef: string): string[]`: git diff set; throws `HygieneGitError`.
- `checkReleaseHygiene(config, options?: CheckReleaseHygieneOptions): HygieneResult`: collect and classify; fails closed.
- `isPatchNoteArtifact(config, filePath: string): boolean`: whether a path is a fragment, release note or archived fragment.
- `isReleaseRelevantFile(config, filePath: string): boolean`: whether a path needs a patch note.
- `HygieneGitError`: error class with `kind: HygieneGitFailureKind`.

### CLI and packaging

- `runCli(argv?, stdout?, stderr?, options?: CliRunOptions): number`: runs a verb, returns the exit code.
- `parseCliArgs(argv: string[])`: parses flags; throws `Unknown argument: <arg>`.
- `verifyPackedBins(options?: VerifyPackedBinsOptions): VerifyPackedBinsResult`: every `bin` executable in the packed tarball.
- `formatPackedBinFailures(result: VerifyPackedBinsResult): string`: human report, `''` when ok.

### Types

Release history: `ReleaseNotesRecord` one dated release; `ReleaseNotesPage` a page of records; `ReleaseNotesReader` `get` and `list` interface; `ReleaseNotesFiles` directory, repository and product; `ReleaseNotification` title, summary, url.
Config: `ReleaseKitConfig` the whole policy object; `ReleaseKitPaths` notes dir, index path, ledger path; `ReleaseKindDef` a kind id, heading, optional bump; `HygieneConfig` hygiene lists and commands; `ResolvedPaths` absolute directories.
Versions: `VersionStrategy` the pluggable policy; `AlphaSemverOptions`, `StableSemverOptions` label options; `BumpLevel` `'major' | 'minor' | 'patch'`; `VersionBumpContext` the bump passed to `next`.
Manifest: `VersionManifestAdapter` read, write, validate, snapshot, artifact metadata; `NpmPackageOptions` file names; `ArtifactMetadata` product and repository.
Fragments: `Fragment` a parsed fragment; `ParsedFrontMatter` meta and body; `WriteNewFragmentOptions` kind, slug, summary.
Rendering: `ReleaseSummary` a published note's header fields; `RenderReleaseNoteOptions` version, date, fragments, commit.
Targets: `ReleaseNotesTarget` publish, validate, hasVersion, snapshot; `ReleaseNotesPublishContext` what a target publishes; `ChangelogTargetOptions` path, title, grouping.
Work summary: `ReleaseWorkItem` one change; `ReleaseWorkGroup` a kind's items; `ReleaseWorkSummary` count and groups.
Announcement: `AiReleaseSummaryRequest` system prompt, input, limit; `AiReleaseSummaryGenerator` async function over it; `GenerateAiReleaseSummaryOptions`; `DiscordEmbedField`; `DiscordReleasePayload`; `BuildDiscordReleasePayloadOptions`; `DiscordFetchResponse`; `DiscordFetch` injectable transport; `PostReleaseToDiscordOptions`; `AnnounceReleaseToDiscordOptions`; `ReleaseAnnouncementResult` posted or skipped; `ReleaseAnnouncementPosted`; `ReleaseAnnouncementSkipped`.
Ledger: `ResolveAnnouncementStatePathOptions`; `AnnouncementStatePathSource` which rule chose the path; `AnnouncementStatePathResolution` path, durable, source; `AnnouncedVersionEntry`; `AnnouncedVersionsFile`.
Anthropic: `AnthropicFetchResponse`; `AnthropicFetch` injectable transport; `AnthropicReleaseSummaryOptions`.
Publish: `BumpVersionOptions`; `BumpVersionResult`; `PublishReleaseOptions`; `PublishReleaseResult`; `ValidateReleaseStateResult`; `CutReleaseOptions`; `CutReleaseResult`; `ReleaseArtifactV1` the release descriptor.
Cairn: `CairnReleaseNotesStatus` imported, unchanged, rejected, skipped, failed; `CairnReleaseNotesResult`; `CairnFetchResponse`; `CairnFetch` injectable transport; `PublishReleaseNotesToCairnOptions`.
Hygiene: `HygieneResult` classification plus warnings; `CheckReleaseHygieneOptions`; `HygieneGitFailureKind` the five git failure kinds.
CLI and bins: `CliRunOptions`; `PackedBinFinding` one bin's verdict; `VerifyPackedBinsResult`; `VerifyPackedBinsOptions`.

## Scope

The source project's Discord bot, public patch-notes site generator, and
deploy-counter scripts remain product-specific. Release-kit owns only the
transport-neutral AI request, an optional Anthropic transport, Discord webhook
payload, and posting mechanics; consumers keep credentials, release URLs, and
orchestration.

## Known limitations & planned hardening

v0.1.0 started as a deliberately **strict-parity** extraction — it
reproduced the original rouge tooling's behavior exactly (proven by a
byte-diff golden test against rouge's real, unmodified scripts), including a
few rough edges that were faithfully preserved rather than "fixed"
mid-extraction. `cutRelease`'s transactional rollback and hygiene's
fail-closed git handling (both documented above) have since closed the two
biggest of those. What remains:

- **Optional-lockfile mode can mask a typo'd `lockFileName`** — a configured
  lockfile path that doesn't exist is silently skipped. → a `requireLockfile`
  option.
- **Release-note metadata labels are format-fixed** (`Release date:`,
  `Stage:`, `Package version:`, and the `# {productName} Patch Notes` index
  heading). Configurable when a consumer needs different wording.

## License

MIT © Andrew Popov
## Verify locally

```bash
npm ci
npm run hooks # once after cloning: enables the pre-push gate
npm run verify
```

## Project policies

See [Contributing](./CONTRIBUTING.md), [Support](./SUPPORT.md), and the
[Security Policy](./SECURITY.md). This package is licensed under [MIT](./LICENSE).
