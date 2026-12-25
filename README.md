# TizenShelf catalog

The list of apps that the [TizenShelf](https://github.com/tizenshelf/tizenshelf)
store installs on Samsung TVs. Each app is one file. Every version is
scanned, and the list is signed in public.

<img src="https://raw.githubusercontent.com/tizenshelf/tizenshelf/main/site/assets/screens/app-1600.jpg" alt="The page of TizenTube in the TizenShelf store on a TV: who made it, a warning about its debugger, the buttons Install and Report a problem, its version and its size.">

[![Check](https://img.shields.io/github/actions/workflow/status/tizenshelf/tizenshelf-catalog/check.yml?branch=main&label=check)](https://github.com/tizenshelf/tizenshelf-catalog/actions/workflows/check.yml)
[![Licence: CC0-1.0](https://img.shields.io/github/license/tizenshelf/tizenshelf-catalog?label=licence)](LICENSE)

**[Browse the apps](https://tizenshelf.github.io/tizenshelf/apps.html)** ·
**[Propose an app](#propose-an-app)** ·
**[Get the store](https://github.com/tizenshelf/tizenshelf#install)**

## Propose an app

Your app must be open source and run on a Samsung TV.

1. Add `apps/<id>.json`. It pins one version of your app: the URL, the size
   in bytes and the SHA-256 hash. [Catalog entries](docs/entries.md) lists
   the fields.
2. Open a pull request. The scan runs, and a bot posts a review card with
   the result.
3. The owner reads the card and approves the listing. Your app is marked
   Community until a reviewer has read its package in depth.

The
[`tizenshelf submit`](https://github.com/tizenshelf/tizenshelf/blob/main/docs/developers.md#tizenshelf-submit)
command does steps 1 and 2 for you. [CONTRIBUTING.md](CONTRIBUTING.md) tells
how your icon and your screenshots get into the entry.

## What a listed app gets

- **One pinned version.** A TV installs a package only when its size and its
  hash are the ones in the entry. [Catalog entries](docs/entries.md)
- **A scan of every version.** The scan reads every file, runs malware
  scanners and runs the app in a TV emulator.
  [The scan](docs/review.md#the-scan)
- **A badge.** Reviewed means that a reviewer read the package. The other
  apps are marked Community, and the TV warns you before it installs one.
  [Badges in full](docs/review.md#badges-in-full)
- **Its updates.** Every 15 minutes, the update bot looks for a new version and
  proposes it. [Updates](docs/review.md#updates)
- **A public signature.** The workflows of this repository sign the catalog
  with Sigstore, and the TV accepts no other signer.
  [The catalog's signature](https://tizenshelf.github.io/tizenshelf/docs/trust.html#the-catalogs-signature)
- **A way out.** A version that proves unsafe is revoked. The store never
  offers it again.
  [Report a problem and revocations](docs/review.md#report-a-problem-and-revocations)

## Where to go next

| You want to                                   | Read                                                                                                      |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| See which apps are listed                     | [The apps](https://tizenshelf.github.io/tizenshelf/apps.html)                                             |
| Install apps on your TV                       | [TizenShelf](https://github.com/tizenshelf/tizenshelf#install)                                            |
| Write or change an entry                      | [Catalog entries](docs/entries.md)                                                                        |
| Know what happens to your pull request        | [How an app gets in](docs/review.md)                                                                      |
| Know when an update merges without a reviewer | [What merges alone](docs/merging.md)                                                                      |
| Read the apps that wait for a review          | [The list of waiting apps](docs/waiting-list.md)                                                          |
| Check the catalog's signature yourself        | [The catalog's signature](https://tizenshelf.github.io/tizenshelf/docs/trust.html#the-catalogs-signature) |
| Change the rules, the scripts or a workflow   | [Contributing](CONTRIBUTING.md)                                                                           |
| Work on it with an AI agent                   | [For agents](AGENTS.md)                                                                                   |
| Maintain the catalog                          | [For the owner](docs/owner.md)                                                                            |

## Help

- **A listed app does something that it should not?** Choose **Report this
  app** on the TV, or use the
  [report form](https://github.com/tizenshelf/tizenshelf-catalog/issues/new/choose).
- **Anything else?** [Support](SUPPORT.md) tells where to ask.

## Licence

The entry data is under [CC0 1.0](LICENSE). The listed apps keep their own
licences, and [Credits](docs/credits.md) names their authors. Not affiliated
with Samsung.

Parts of this project are written with AI tools. A maintainer decides what
merges; tests and real TVs check it.
