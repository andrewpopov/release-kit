---
kind: reference
summary: "Defaults, thrown errors and option types for every runtime export of release-kit's one library entry, dist/index.js"
---
# Library entry reference

`package.json` has one library entry, `main: dist/index.js` (types `dist/index.d.ts`), and one bin, `release-kit` (`dist/cli.js`). There is no `exports` map. The README `## API` lists every name with its signature; this page adds what each does when it is not obvious: defaults, thrown messages, side effects. Error texts are copied from `src/`.

## Config (`src/config.ts`)

- `defineConfig(config)` returns `config` unchanged; it exists for type inference.
- `resolvePaths({ rootDir, paths })` returns `{ rootDir, notesDir, unreleasedDir, releasesDir, archiveDir, indexPath }`, resolved against `rootDir`. `unreleasedDir`, `releasesDir` and `archiveDir` are subfolders of `notesDir`.
- `renderTitle(config, version)` fills `{productName}` and `{version}` in `titleTemplate`. `titleRegExp(config)` builds the matching start-anchored multiline regex, with `{version}` as a `[^\s]+` capture group.
- `applyTemplate(template, vars)` replaces `{key}` placeholders from `vars`.
- Optional config fields and their defaults: `notesTarget` defaults to `patchNotesDirTarget()`; `hygiene.allowMissingHistory` is unset (closed); `hygiene.excludePatterns` defaults to `DEFAULT_HYGIENE_EXCLUDE_PATTERNS`; `installFromGit` is off; `history` is off.

## Versions (`src/version.ts`, `src/manifest.ts`)

- `alphaSemver({ versionLabel? })` accepts `X.Y.Z-alpha.N` and bumps only `N`. It throws `<label> "<v>" must use alpha semver, for example 0.1.0-alpha.0.` The label defaults to `"Version"`.
- `stableSemver({ versionLabel? })` accepts `X.Y.Z`, declares `bumpLevelSupport: 'supported'`, defaults to a patch bump and throws `<label> "<v>" must use stable semver, for example 1.0.0.` A `major` bump becomes a minor bump while the major version is 0.
- `DEFAULT_KIND_BUMP`: conventional weights for the well-known kind ids (`breaking` is `major`, `added` is `minor`). Any other id is `patch` unless its `ReleaseKindDef.bump` says otherwise.
- `resolveBumpLevel(ids, kinds)` returns the highest level across the ids, `patch` for an empty list. It throws `Kind "<id>" declares an unknown bump level "<x>". Expected one of: major, minor, patch.` for a bad declaration.
- `npmPackage({ packageFileName?, lockFileName? })` reads and writes `package.json` and, when present, `package-lock.json`. A missing lockfile is skipped. A lockfile without `packages[""].version` throws `<lockFileName> is missing packages[""].version.` It implements `snapshot` and `readArtifactMetadata`.

## Fragments and rendering (`src/fragments.ts`, `src/render.ts`, `src/work-summary.ts`)

- `parseFrontMatter(source, filePath?)` throws `Patch-note fragment <path> must start with YAML-style front matter.` without a leading `---` block, and `Invalid front matter line in <path>: <line>` for a line with no colon. Comment lines (`#`) and blanks are skipped; surrounding quotes are stripped from values.
- `parseFragment(filePath, rootDir, config)` reads `change:` (legacy `kind:` still reads; `change` wins). It throws `<path> has change "<k>". Expected one of: <ids>.`, `<path> is missing a summary.` (the `summary` key, falling back to `title`), `<path> needs a short body paragraph.`, or the first content issue (placeholder body, trailing-period summary).
- `collectFragments(config)` returns `[]` when `unreleased/` is missing; otherwise every `.md` there except `README.md` and `_*`, ordered by configured kind, then file name.
- `writeNewFragment(config, { kind?, slug?, summary? })` writes `<unreleasedDir>/<kind>-<slug>.md` and returns its path. `kind` defaults to the first configured kind; `slug` defaults to the slugified summary. It throws `Unknown change "<k>". Expected one of: <ids>.`, `Missing --slug for the new patch-note fragment.`, `Missing --summary for the new patch-note fragment.`, or `<path> already exists.` The body is `config.fragmentBodyPlaceholder`.
- `slugify` lowercases, collapses non-alphanumerics to `-`, trims dashes and cuts at 80 characters. `todayIso(now?)` is `YYYY-MM-DD` (UTC). `normalizeFragmentBody` strips leading `- ` bullets and joins lines with one space.
- `summarizeReleaseWork(config, fragments)` groups fragments by configured kind, omitting empty kinds; descriptions use the same normalized text as the markdown note.

## Publish and validate (`src/publish.ts`, `src/notes-target.ts`)

- `resolveVersion` returns the trimmed explicit version or the manifest's current one. `nextVersion` returns the explicit version, or the strategy's next version weighted by the unreleased fragments' highest bump.
- A non-patch implicit bump from a strategy without `bumpLevelSupport` of `'supported'` or `'ignored'` throws `Refusing to auto-version a <level> release: ...` (from `nextVersion`, `bumpVersion` and `cutRelease`). Pass an explicit version or declare the support.
- `bumpVersion(config, { version? })` asserts the version with the strategy, writes the manifest and returns `{ previousVersion, version }`.
- `publishRelease(config, { version?, date?, commit?, force?, allowEmpty? })` throws `No unreleased patch-note fragments found. Use --allow-empty to publish an empty note.` with no fragments, and `Release notes for <v> already exist. Re-run with force to overwrite.` for an existing release without `force`.
- `cutRelease` is bump, publish, validate, transactional: a failure at any step restores the manifest, the notes output and moved fragments, and a failed final validation throws `Release <v> was cut but failed validation:` followed by the errors. A rollback failure is appended to, never replaces, that error.
- `validateReleaseState(config, version?)` returns `{ ok, errors, version }` and never throws for a validation problem. With `installFromGit`, it also flags a `scripts` entry named in `GIT_INSTALL_TRIGGERS` and a `workspaces` field in `package.json`.
- `createReleaseArtifactV1(config, result, commit = '')` runs `validateReleaseState` first and throws `Release <v> is not validated: <errors>` on failure.
- `getGitShortSha(rootDir)` runs `git rev-parse --short HEAD` with a 5 s timeout and returns `""` on any failure.
- `changelogTarget({ changelogPath?, title?, groupByKind? })` defaults to `CHANGELOG.md`, title `Changelog`, flat bullets. `datedNotesTarget(repository)` writes dated, Git-reviewed files for `readDatedReleaseNotes`.

## Hygiene (`src/hygiene.ts`)

- `collectChangedFiles(rootDir, baseRef)` throws `HygieneGitError` with a `kind` of `git-unavailable`, `not-a-git-repo`, `base-ref-not-found`, `insufficient-history` or `git-command-failed`.
- `checkReleaseHygiene(config, { baseRef?, allowMissingHistory? })` defaults `baseRef` to `config.hygiene.baseRef`. With `allowMissingHistory`, only the two history kinds fall back to a working-tree check and add a `warnings` entry.
- `DEFAULT_HYGIENE_EXCLUDE_PATTERNS` is `['**/__tests__/**', '**/__mocks__/**', '*.test.*', '*.spec.*']`. A pattern with `/` matches the full path; one without matches the basename.
- `classifyReleaseHygiene` is pure: it takes the changed files and returns the `HygieneResult`.

## Announcements (`src/announcement.ts`, `src/announced.ts`, `src/anthropic.ts`, `src/dated-announcement.ts`)

- `buildAiReleaseSummaryPrompt(config, work, { version, audience?, maxCharacters? })` defaults `maxCharacters` to `RELEASE_SUMMARY_MAX_CHARACTERS` (360) and `audience` to `the product community`. It throws `AI release summary maxCharacters must be an integer of at least 80.`
- `generateAiReleaseSummary` calls the injected `generate` and throws `AI release summary generator returned an empty summary.` on blank output.
- `buildDiscordReleasePayload` sets `allowed_mentions: { parse: [] }`, a title `<product> <version> released` cut to 256 characters, and a description cut to 360. A non-HTTP(S) `releaseUrl` throws `Release notes URL must use HTTP(S).`
- `postReleaseToDiscord` accepts only HTTPS `discord.com` or `discordapp.com` webhook URLs. It throws `Discord webhook URL is invalid.`, `Discord webhook URL must be an HTTPS discord.com webhook URL.`, `No fetch implementation is available for the Discord webhook request.`, or `Discord webhook failed with status <n>: <body>` (body cut to 300).
- `announceReleaseToDiscord` skips a version already in the ledger (`announceOnce` default true; `force` overrides) and records the version after a successful post. It warns when the ledger path is not durable.
- Ledger path, first hit wins: the `stateFile` option, env `RELEASE_ANNOUNCE_STATE`, `config.paths.announcementStateFile`, env `DEPLOY_KIT_SHARED_DIR` plus `/release-announcements.json`, an existing sibling `shared/` directory, then a file inside `rootDir` (`durable: false`).
- `createAnthropicReleaseSummaryGenerator({ apiKey?, model?, maxTokens?, fetch? })` defaults to env `ANTHROPIC_API_KEY`, model `claude-haiku-4-5`, `maxTokens` 1024. It throws `Missing Anthropic API key. Set ANTHROPIC_API_KEY or pass apiKey explicitly.`, `Anthropic maxTokens must be a positive integer.`, `Anthropic model must not be empty.`, `Anthropic Messages API failed with status <n>...` or `Anthropic Messages API returned no text content.`
- `announceDatedReleaseToDiscord` reads env `DISCORD_RELEASE_WEBHOOK`; it never throws for a missing webhook (`{ posted: false, reason: 'webhook-unconfigured' }`) and returns reasons `no-release-notes` and `already-announced`. It throws `Release history is not configured.` without `config.history`.

## Dated notes (`src/release-history.ts`)

- `RELEASE_SUMMARY_MAX_CHARACTERS` is 360. `validateReleaseNotesRecord` throws `Invalid release record.`, `Unsupported release record schema.`, `Invalid release date.`, `Release repository must be owner/name.`, `Invalid release id.` or `Release <field> must be nonempty text of at most <n> characters.`
- `readDatedReleaseNotes({ directory, repository, product })` returns `[]` for a missing directory, reads files named `YYYY-MM-DD-<slug>.md` (at most 1,000,000 bytes) and sorts newest first.
- `createFileReleaseNotesReader` pages with `page` default 1 and `pageSize` default 20 (1 to 50); anything else throws `Invalid release page.`
- `writeDatedReleaseNotes(directory, record)` writes with the `wx` flag and returns the path; rewriting identical notes is fine, different notes throw `Release <id> already exists with different notes.`
- `releaseNotesUrl(baseUrl, id)` throws `Release notes base must be an HTTP(S) URL without credentials, query or fragment.`

## Cairn (`src/cairn-publish.ts`)

- `publishReleaseNotesToCairn` never throws. It returns `{ status, url, reason? }` with `status` one of `imported` (HTTP 201), `unchanged` (200), `rejected` (422), `skipped` (missing `projectId` or `secret`) or `failed` (anything else, including a 15,000 ms default timeout). It signs the body with HMAC-SHA256 in `x-hub-signature-256`. Default endpoint: `DEFAULT_CAIRN_RELEASE_NOTES_ENDPOINT`.
- `deriveCairnReleaseNotesSecret(master, projectId)` is the hex HMAC-SHA256 of `release-notes:<projectId>` keyed by `master`.

## Packed bins and CLI (`src/packed-bins.ts`, `src/cli.ts`)

- `verifyPackedBins({ rootDir?, tarballPath? })` runs `npm pack` into a temp directory when no tarball is given. `verifyBinModesInGit` is the Windows fallback and checks the mode git recorded; it is not equivalent.
- `runCli(argv?, stdout?, stderr?, { cwd?, config? })` returns the exit code (0 ok; 1 for an unknown command) and lets other errors propagate. It loads `release-kit.config.js` or `.cjs` from the root unless `config` is given; with neither it throws `No release-kit.config.js (or .cjs) found in <dir>. Create one that exports a ReleaseKitConfig (see defineConfig).`
- `parseCliArgs(argv)` throws `Unknown argument: <arg>` for an unrecognised flag.

## Types

Every exported type is listed under README `## API`, under "Types".

## How we got here

- 2026-12-20: written from `src/` for the doc rollout (BRAIN-5105).
