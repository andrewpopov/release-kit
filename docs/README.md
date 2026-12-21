# release-kit documentation

Durable docs only. Plans and progress live in Cairn; release history is `CHANGELOG.md`.

| Folder | What it holds | Default kind |
|---|---|---|
| [architecture/](./architecture/) | The numbered rules the code keeps, each with its guard test | architecture |
| [reference/](./reference/) | Every runtime export of the package entry: signature, defaults, throws | reference |

## Where does X go

- Install, quick start, CLI verbs and the config seam: the root `README.md`.
- A rule the code must keep, and the test that fails when it breaks: `architecture/rules.md`.
- A function's defaults, thrown errors and option types: `reference/library.md`.
- Release steps: `RELEASING.md`. Fragment format for this repo's own releases: `.changes/README.md`.
