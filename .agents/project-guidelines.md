# release-kit project guidelines

Reusable release/patch-note toolkit (`@andrewpopov/release-kit`): version strategies, fragment-based patch notes, release cut/publish/validate, release-hygiene enforcement. The consumer injects all policy through a `ReleaseKitConfig`; this repo owns only mechanism. It has zero runtime dependencies and is installed from a git tag, not npm.

Workflow standards (lanes, branches, docs-in-same-change) come from `~/proj/CLAUDE.md`; fleet rules from `packages-meta`; code standards from `agent_brain/knowledge/shared-package-standards.md`. None are restated here.

## Commands and gates

Run through `lane run` per `~/proj/CLAUDE.md`; the commands are `package.json` scripts.

| Need | Command |
|---|---|
| Typecheck | `npm run typecheck` |
| Unit tests (vitest, `src/__tests__/*.test.ts`) | `npm test`, or `npx vitest run <file>` for one file |
| Build `dist/` (tsc, chmod `dist/cli.js`) | `npm run compile` |
| Committed `dist/` matches source | `npm run verify:dist-fresh` |
| Packed tarball: ESM and CJS named exports, bin mode, `release-kit --help` | `npm run verify:pack` |
| Release state of this repo | `npm run release:check` |
| Whole gate | `npm run verify` (typecheck, test, compile, dist-fresh, pack, release:check, `npm audit --omit=dev --audit-level=high`) |
| Does a change need a fragment | `npm run release:hygiene -- --base origin/master` |
| Enable the pre-push gate once | `npm run hooks` |

- `.githooks/pre-push` runs `npm install` (fails if the lockfile changes), `deploy-kit verify-pins`, then `npm run verify`. GitHub Actions is disabled fleet-wide, so this hook is the CI. `--no-verify` is for WIP or docs-only pushes, never to pass a red check.
- `dist/` is committed and consumers install it. After any change under `src/`, run `npm run compile` and commit the result.
- The repo dogfoods itself: `release-kit.config.js` requires `./dist/index.js` and every `release:*` script runs `node dist/cli.js`. A stale `dist/` breaks the release scripts.
- A change under `src/`, `scripts/` or `package.json` needs a fragment: `npm run release:note -- --kind <breaking|added|changed|fixed|security> --slug <slug> --summary "<text>"`. Release steps are in `RELEASING.md`, contribution rules in `CONTRIBUTING.md`.

## Architecture rules

The numbered rules and their guard tests are in [`docs/architecture/rules.md`](../docs/architecture/rules.md). The ones that bite most often:

- Every export of `src/index.ts` is a compatibility commitment. Add names as shorthand re-exports (`export { a, b } from './x'`), never renamed or computed, so Node ESM can see them in the CommonJS build.
- Zero runtime dependencies; front matter and semver are hand-rolled.
- Hygiene fails closed on any git failure. `allowMissingHistory` is the only opt-in downgrade and is never a default.
- `cutRelease` is transactional: snapshot before the first write, roll back on any later failure, never overwrite a file changed by someone else.
- Config carries policy (paths, kinds, wording, strategy, manifest adapter, notes target); mechanism modules take a `ReleaseKitConfig` and never hardcode a consumer's values.

## Conventions

- TypeScript source in `src/`, one module per concern, tests beside it in `src/__tests__/`. `dist/` is generated output.
- Test titles are cited by `docs/architecture/rules.md`; rename a cited test and the rule in the same change.
- Public surface changes update the README `## API` section and `docs/reference/library.md` in the same change. Where the README and the code disagree, the code wins.

## Pointers

- `README.md`: install, quick start, CLI, config seam, `## API`.
- `docs/README.md`: map of the docs folder.
- `docs/reference/library.md`: defaults, throws and types for every export.
- `RELEASING.md`, `CONTRIBUTING.md`, `.changes/README.md`: release and fragment mechanics.
- `packages-meta` (`docs/reference/PACKAGE_CATALOG.md`): this package's fleet role.
