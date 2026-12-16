---
change: added
summary: Fragments are written with the change key and kind is still read
---

`release-kit note --kind <id>` keeps its flag but now writes `change: <id>` into the new fragment. The reader accepts `change:` or the legacy `kind:` in an unreleased fragment and prefers `change:` when both are present, so fragments written before this release keep working. `Fragment.kind` and the `--kind` flag are unchanged, the reader's and writer's error messages now say "change", and existing archives are left untouched.
