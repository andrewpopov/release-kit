---
kind: architecture
summary: "The numbered invariants release-kit keeps: fail-closed hygiene, transactional cut, byte parity, fragment keys, announce-once ledger, packed bins"
---
# release-kit rules

A guard is the test file and the exact title of the test that fails when the rule breaks. Titles are copied from the test files; rename a test and its rule together.

1. **Hygiene fails closed on a git failure.** A missing git, a non-repo, an unresolvable base ref or too little history throws `HygieneGitError`; an empty changed-file set is never read as "clean".
   Guard: `src/__tests__/hygiene-git-failures.test.ts` "a non-git directory throws not-a-git-repo, not an empty pass"

2. **The history downgrade is opt-in and unset means closed.** `hygiene.allowMissingHistory` is `false` unless a consumer sets it.
   Guard: `src/__tests__/hygiene-git-failures.test.ts` "does NOT default to true — an unset config still fails closed"

3. **Only two failure kinds can be downgraded.** `base-ref-not-found` and `insufficient-history` fall back to a working-tree check with a warning; `git-unavailable`, `not-a-git-repo` and `git-command-failed` never do.
   Guard: `src/__tests__/hygiene-git-failures.test.ts` "an unrecognised (signal-terminated) merge-base failure fails closed even with allowMissingHistory enabled (PKG-140 finding C)"

4. **A cut is transactional.** The manifest, the notes target output and the archived fragments are snapshotted before the first write and restored if bump, publish, archive or validation fails.
   Guard: `src/__tests__/cut-atomicity.test.ts` "a post-publish validation failure rolls back the bump, the changelog write, AND the fragment archive move"

5. **Preflight failures write nothing.** A malformed lockfile fails before any write and leaves the tree byte-for-byte unchanged.
   Guard: `src/__tests__/cut-atomicity.test.ts` "a malformed lockfile fails BEFORE any write, and the tree is byte-for-byte unchanged"

6. **Rollback never clobbers someone else's edit.** A file changed after the cut wrote it is left alone and reported in the error.
   Guard: `src/__tests__/cut-atomicity.test.ts` "finding B: a concurrent edit written after the cut publishes survives rollback untouched, and is reported"

7. **A rollback failure never hides the original error.** The rollback failure is appended, original first.
   Guard: `src/__tests__/fs-snapshot.test.ts` "a failing rollback appends its failure to (never masks) the original error, original first"

8. **A scaffold placeholder is never published.** `cutRelease` refuses a fragment whose body is still the generated placeholder.
   Guard: `src/__tests__/placeholder-body.test.ts` "cutRelease refuses to publish a placeholder-body fragment"

9. **Hygiene content checks are a ratchet.** Only fragments changed in this diff are checked for a placeholder body or a trailing-period summary.
   Guard: `src/__tests__/release-hygiene.test.ts` "a pre-existing (unchanged) placeholder fragment does not fail hygiene — the ratchet"

10. **Test-only changes need no fragment, but exact curated files are never excluded.** `excludePatterns` applies to prefix matches only, never to `relevantFiles` or `relevantDocFiles`.
    Guard: `src/__tests__/release-hygiene.test.ts` "exact relevantFiles/relevantDocFiles entries are never excluded, even if they look like a test file"

11. **The default notes target is byte-identical to rouge's scripts.** `patchNotesDirTarget` reproduces the extracted behavior exactly.
    Guard: `src/__tests__/golden.test.ts` "cut: stdout, release file, archive, index, package.json/lock all byte-identical"

12. **`change:` wins over the legacy `kind:` fragment key.** An invalid or empty `change:` throws and never falls back to `kind:`.
    Guard: `src/__tests__/fragment-key.test.ts` "c: change wins over kind in either line order"
    Also `src/__tests__/fragment-key.test.ts` "d: an invalid change: value throws and does not fall back to kind:" and "e: an empty change: line throws and does not fall back to kind:"

13. **A release artifact describes one release.** With a cumulative target such as `changelogTarget()`, `renderedNotes` and `date` come from the publish result, not from re-parsing the file.
    Guard: `src/__tests__/release-artifact.test.ts` "a changelogTarget() cut against a CHANGELOG with prior versions yields an artifact scoped to only the new release, with a real date"

14. **The artifact needs no `package.json`.** A custom manifest adapter supplies product and repository, with `config.productName` and `rootDir` as fallbacks.
    Guard: `src/__tests__/release-artifact.test.ts` "a custom manifest adapter with no package.json at the root still produces a valid artifact"

15. **The announce-once ledger never throws.** Reads degrade to an empty list and a failed write is warned and swallowed.
    Guard: `src/__tests__/announced.test.ts` "never throws when the write target is unwritable"
    Also `src/__tests__/announced.test.ts` "returns an empty list for a missing file", "returns an empty list for an empty file", "returns an empty list for unparseable JSON" and "degrades junk announced shapes to an empty list without throwing"

16. **The ledger is namespaced by product, and legacy entries still match.** Two products with one version do not suppress each other.
    Guard: `src/__tests__/announced.test.ts` "two products with the same version do not suppress each other"

17. **`installFromGit` rejects npm lifecycle keys.** A `scripts` entry named `prepare`, `build`, `prepack`, `install`, `preinstall` or `postinstall`, or a `workspaces` field, in `package.json` makes npm install dev dependencies in a git dependency, so `release:check` reports each.
    Guard: `src/__tests__/install-from-git.test.ts` "each offending key is reported separately"
    Also `src/__tests__/install-from-git.test.ts` "a workspaces field fails by name"

18. **Every declared bin is executable in the packed tarball.** A 644 bin fails and the report names the bin and target.
    Guard: `src/__tests__/packed-bins.test.ts` "a 644 bin fails as not-executable and the failure names the bin and target path"

19. **An invalid kind bump level throws; a prototype key is not a kind.** `resolveBumpLevel` never ranks an inherited `Object.prototype` key as patch.
    Guard: `src/__tests__/version.test.ts` "an inherited Object.prototype key is rejected, not silently ranked as patch"

20. **Index exports are static shorthand and zero runtime dependencies.** `src/index.ts` lists static names, with two aliases (`run as runCli`, `parseArgs as parseCliArgs`), so Node ESM sees them in the CommonJS build; `package.json` has no `dependencies`.
    No guard in the test suite. `scripts/verify-pack.mjs` checks ESM named imports from the packed tarball inside `npm run verify`.

21. **Consumers own policy, release-kit owns mechanism.** Paths, kinds, wording, version strategy, manifest adapter and notes target arrive in `ReleaseKitConfig`.
    No guard

## How we got here

- 2026-12-20: rules written down from the existing tests (BRAIN-5105).
