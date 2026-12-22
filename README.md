<h1 align="center"><img src="https://raw.githubusercontent.com/tizenshelf/tizenshelf/main/site/assets/mark.svg" width="56" height="56" alt=""><br>TizenShelf catalog</h1>

<p align="center">The signed list of apps that the TizenShelf store installs.</p>

<p align="center">
<a href="https://tizenshelf.github.io/tizenshelf/apps.html"><b>See the apps</b></a> ·
<a href="#propose-an-app"><b>Propose an app</b></a> ·
<a href="https://tizenshelf.github.io/tizenshelf/install.html"><b>Get the store</b></a>
</p>

<p align="center"><a href="https://tizenshelf.github.io/tizenshelf/apps.html"><img src="https://raw.githubusercontent.com/tizenshelf/tizenshelf/main/site/assets/product/apps.webp" alt="The apps in the catalog: Nuvio, TizenTube, Free My TV, Jellyfin, StremioK, OpenIPTV, Moonlight, FAKE-08 and Twellie."></a></p>

<p align="center">
<a href="https://github.com/tizenshelf/tizenshelf-catalog/actions/workflows/check.yml"><img src="https://img.shields.io/github/actions/workflow/status/tizenshelf/tizenshelf-catalog/check.yml?branch=main&label=check" alt="Check"></a>
<a href="LICENSE"><img src="https://img.shields.io/github/license/tizenshelf/tizenshelf-catalog?label=licence" alt="Licence: CC0-1.0"></a>
</p>

## Propose an app

Your app must be open source and run on a Samsung TV.

1. Add `apps/<id>.json`. It pins one version of your app: the URL, the size in bytes and the
   SHA-256 hash. [Catalog entries](docs/entries.md) lists the fields.
2. Open a pull request. The scan runs, and a bot posts a review card with the result.
3. The owner reads the card and approves the listing. Your app is marked Community until a reviewer
   has read its package in depth.

[`tizenshelf submit`](https://github.com/tizenshelf/tizenshelf/blob/main/docs/developers.md#tizenshelf-submit)
does steps 1 and 2 for you. [CONTRIBUTING.md](CONTRIBUTING.md) tells how your icon and screenshots
get into the entry.

## What a listed app gets

- **One pinned version.** The TV installs a package only when its size and hash match the entry.
- **A scan of every version**: every file, malware scanners, and a run in a TV emulator.
  [The scan](docs/review.md#the-scan)
- **A badge.** Reviewed: a reviewer read the package. Community: the TV warns before it installs.
  [Badges](docs/review.md#badges-in-full)
- **Its updates.** Every 15 minutes the update bot looks for a new version and
  proposes it.
  [Updates](docs/review.md#updates)
- **A public signature.** This repository's workflows sign the catalog with Sigstore; the TV
  accepts no other signer.
  [The signature](https://tizenshelf.github.io/tizenshelf/docs/trust.html#the-catalogs-signature)
- **A way out.** A version that proves unsafe is revoked, and the store never offers it again.
  [Revocations](docs/review.md#report-a-problem-and-revocations)

## Docs

**List an app:** [Catalog entries](docs/entries.md) · [How an app gets in](docs/review.md) ·
[What merges alone](docs/merging.md) ·
[Apps that wait](docs/waiting-list.md)

**Work on it:** [Contributing](CONTRIBUTING.md) · [For the owner](docs/owner.md) ·
[Support](SUPPORT.md)

A listed app does something it should not? Choose **Report a problem** on the TV, or use the
[report form](https://github.com/tizenshelf/tizenshelf-catalog/issues/new/choose).

## Licence

The entry data is under [CC0 1.0](LICENSE). The listed apps keep their own licences;
[Credits](docs/credits.md) names their authors. Not affiliated with Samsung.

Parts of this project are written with AI tools. A maintainer decides what merges; tests and real
TVs check it.
