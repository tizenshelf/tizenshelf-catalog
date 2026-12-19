# TizenShelf catalog

<img src="https://raw.githubusercontent.com/tizenshelf/tizenshelf/main/site/assets/screens/lockup-1600.jpg" width="640" alt="The TizenShelf store on a Samsung TV, showing its apps as a grid. A phone beside it shows the installer's last step.">

The signed list of apps that the TizenShelf store installs on Samsung Tizen
TVs.

[![Check](https://img.shields.io/github/actions/workflow/status/tizenshelf/tizenshelf-catalog/check.yml?branch=main&label=check)](https://github.com/tizenshelf/tizenshelf-catalog/actions/workflows/check.yml)
[![Publish](https://img.shields.io/github/actions/workflow/status/tizenshelf/tizenshelf-catalog/publish.yml?branch=main&label=publish)](https://github.com/tizenshelf/tizenshelf-catalog/actions/workflows/publish.yml)
[![CodeQL](https://img.shields.io/github/actions/workflow/status/tizenshelf/tizenshelf-catalog/codeql.yml?branch=main&label=CodeQL)](https://github.com/tizenshelf/tizenshelf-catalog/actions/workflows/codeql.yml)
[![OpenSSF Scorecard](https://img.shields.io/ossf-scorecard/github.com/tizenshelf/tizenshelf-catalog?label=OpenSSF%20Scorecard)](https://scorecard.dev/viewer/?uri=github.com/tizenshelf/tizenshelf-catalog)
[![Licence: CC0-1.0](https://img.shields.io/github/license/tizenshelf/tizenshelf-catalog?label=licence)](LICENSE)
[![Signed with Sigstore](https://img.shields.io/badge/signed-Sigstore-informational)](#verify-the-catalog)

[Browse the apps](https://tizenshelf.github.io/tizenshelf/apps.html) ·
[Propose an app](#propose-an-app) ·
[Get the store](https://github.com/tizenshelf/tizenshelf#install)

## How it works

This is the list of apps that the
[TizenShelf](https://github.com/tizenshelf/tizenshelf) store installs on
Samsung TVs. Each app is one JSON file in [`apps/`](apps) that pins a single
version by its size and SHA-256 hash. Every proposed version is scanned
before it merges; after the merge, this repository's `publish` and
`timestamp` workflows sign the catalog with Sigstore, and the TV accepts no
other signer. An app that a person has looked at carries the Reviewed or
Verified badge. The others are marked Community, and the TV warns you before
it installs one. To see what is listed now,
[browse the apps](https://tizenshelf.github.io/tizenshelf/apps.html).

## Propose an app

1. Add `apps/<id>.json`. It pins one version: the URL, the size in bytes and
   the SHA-256 hash. [docs/entries.md](docs/entries.md) lists the fields.
2. Open a pull request. The scan runs and posts a review card.
3. A reviewer reads the card and the package. Until a reviewer has looked at
   both, the app keeps the Community badge.

The `tizenshelf submit` command of the
[TizenShelf CLI](https://github.com/tizenshelf/tizenshelf/blob/main/docs/developers.md#tizenshelf-submit)
does steps 1 and 2 for you. [Review and merging](docs/review.md) has every
rule, including how updates are bumped and merged, and
[CONTRIBUTING.md](CONTRIBUTING.md) covers the rest.

If a listed app misbehaves, choose **Report this app** on the TV or use the
[report form](https://github.com/tizenshelf/tizenshelf-catalog/issues/new/choose).
A version that proves unsafe is revoked, and the store never offers it again.

## Verify the catalog

The store reads the published copy at
[tizenshelf.github.io/tizenshelf-catalog](https://tizenshelf.github.io/tizenshelf-catalog/).
Each metadata file carries its Sigstore bundle next to the signed part, and
Rekor, Sigstore's public log, records every signature. To check a file as the
TV does:

```sh
curl -sO https://tizenshelf.github.io/tizenshelf-catalog/timestamp.json
jq -cjS .signed timestamp.json > signed.json
jq .bundle timestamp.json > bundle.sigstore.json
cosign verify-blob --bundle bundle.sigstore.json \
  --certificate-identity-regexp '^https://github.com/tizenshelf/tizenshelf-catalog/\.github/workflows/(publish|timestamp)\.yml@refs/heads/main$' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com signed.json
```

[Catalog and trust](https://tizenshelf.github.io/tizenshelf/docs/trust.html#the-catalogs-signature)
explains what else the TV checks, and what these checks cannot stop.

## How it is made

Parts of this project are written with AI tools. A maintainer decides what
merges; tests and real TVs check it. To work on it with an agent of your own,
see [AGENTS.md](AGENTS.md).

## Licence

The entry data is under [CC0 1.0](LICENSE). The listed apps keep their own
licences, and [docs/credits.md](docs/credits.md) names their authors. Not
affiliated with Samsung.
