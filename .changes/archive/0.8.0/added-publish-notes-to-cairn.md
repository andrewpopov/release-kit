---
kind: added
summary: Publish a deployed release's notes to Cairn with publishReleaseNotesToCairn
---

`publishReleaseNotesToCairn` signs and posts the current version's release notes to Cairn's release-notes webhook and returns the page URL, so a deploy can pass it to `announceReleaseToDiscord` as `releaseUrl`. It never throws: a missing secret, a build error, a timeout or a rejection returns a status and a logged reason. `buildDeployedReleaseArtifact` and `deriveCairnReleaseNotesSecret` are exported alongside it.
