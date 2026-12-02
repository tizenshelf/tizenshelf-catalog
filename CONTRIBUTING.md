# Contributing to the TizenShelf catalog

Thank you for helping. The catalog grows with each app that people propose,
and with each report that keeps it safe. By taking part, you agree to the
[code of conduct](CODE_OF_CONDUCT.md).

The main guide is
[TizenShelf's CONTRIBUTING.md](https://github.com/tizenshelf/tizenshelf/blob/main/CONTRIBUTING.md).
It covers the ways to help, the development setup and where to ask. This page
covers what is special to the catalog.

## Ways to help

- **Propose an app.** Open source, for Samsung TVs. See below.
- **Report an app.** An app does something it should not, or a version is
  broken: use the
  [report form](https://github.com/tizenshelf/tizenshelf-catalog/issues/new/choose).
- **Improve the rules.** The workflows, the scripts in `scripts/` and the
  YARA rules in `yara/`. Issues labelled
  [`good first issue`](https://github.com/tizenshelf/tizenshelf-catalog/labels/good%20first%20issue)
  and
  [`help wanted`](https://github.com/tizenshelf/tizenshelf-catalog/labels/help%20wanted)
  are a good start.

## Propose an app to the catalog

1. Add `apps/<id>.json`. The `<id>` is a lower-case slug of 3 to 40
   characters. The entry pins one version: the URL, the size in bytes and
   the SHA-256 hash. [docs/entries.md](docs/entries.md) lists every field.
2. Open a pull request. The `tizenshelf submit` command of the
   [TizenShelf CLI](https://github.com/tizenshelf/tizenshelf/blob/main/docs/developers.md#tizenshelf-submit)
   does steps 1 and 2 for you. `tizenshelf check` runs the same scan on your
   computer first.
3. The scan runs. A bot posts a review card with the result.
4. A reviewer reads the review card and the package, and approves the app.

The scan checks:

- the pinned size and hash of the package;
- every file, for risky code: privileges, hosts, `eval`, remote scripts,
  `child_process`, the shared folder, the debug bridge, obfuscated code and
  native binaries;
- ClamAV, OSV-Scanner and the YARA rules;
- a VirusTotal lookup by hash, when the catalog has a VirusTotal key;
- an emulator run with the clock at now, +30, +90 and +365 days. A request
  to a host that the entry does not declare is a finding;
- a rebuild from source, if the entry has a `build` recipe;
- the source on GitHub or npm, which the scan asks directly.

The reviewer checks that the app does what its entry says. The reviewer
also checks that its hosts and privileges fit what it does. [docs/review.md](docs/review.md) has
every rule, and the rules for updates.

## Pull requests that change the rules

Use Conventional Commits with a scope and a lower-case subject, for example
`ci(catalog): pin the scanner image`. One concern per commit. The `check`
workflow tests the merge gate, the YARA rules and the jail of the emulator run on
each pull request.

## Report a vulnerability

Never report a vulnerability in a public issue. See
[SECURITY.md](SECURITY.md).
