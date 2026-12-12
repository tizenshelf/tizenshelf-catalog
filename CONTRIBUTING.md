# Contributing to the TizenShelf catalog

How to propose an app, report one, or change the catalog's rules. By taking
part, you agree to the [code of conduct](CODE_OF_CONDUCT.md).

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

[The scan](docs/review.md#the-scan) lists each check.

The catalog also finds apps itself and proposes them
([docs/review.md](docs/review.md#apps-the-catalog-finds-itself)). If you
made an app, you can help its entry:

- Put screenshots of the app on the TV in your README, as files in your
  repository, at 1920x1080 or another 16:9 size, PNG or JPEG, at most 1 MiB
  each. The catalog uses them instead of frames that it takes itself.
- Name a PNG icon of at least 512 pixels in your `config.xml`.
- To change an entry, open a pull request on `apps/<id>.json`, or comment on
  the pull request that proposes your app.

The reviewer checks that the app does what its entry says. The reviewer
also checks that its hosts and privileges fit what it does. [docs/review.md](docs/review.md) has
every rule, and the rules for updates.

## Pull requests that change the rules

Use Conventional Commits with a scope and a lower-case subject, for example
`ci(catalog): pin the scanner image`. One concern per commit. The `check`
workflow tests the merge gate, the YARA rules and the jail of the emulator run on
each pull request.

## Maintainer's own changes

GitHub does not let you approve your own pull request. Push your branch, then run the `propose`
workflow from `main` with the branch name and a title. The bot copies the branch to `bot/<branch>`
and opens the pull request, so you can review and approve it, and `merge` merges it. After a new
push to your branch, for example after a rebase, the `pushed` workflow starts `propose` again by
itself. The bot then offers the new head, and that head needs a new approval. If the pull request
still shows the old head, run `propose` by hand again.

## Report a vulnerability

Never report a vulnerability in a public issue. See
[SECURITY.md](SECURITY.md).
