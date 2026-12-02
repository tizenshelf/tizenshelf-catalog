<p align="center">
  <img src="https://tizenshelf.github.io/tizenshelf/assets/mark.svg" width="96" height="96" alt="" />
</p>

<h1 align="center">TizenShelf catalog</h1>

<p align="center">
  <b>The signed list of apps that TizenShelf offers on Samsung TVs.</b>
</p>

<p align="center">
  <a href="https://github.com/tizenshelf/tizenshelf-catalog/actions/workflows/publish.yml"><img src="https://img.shields.io/github/actions/workflow/status/tizenshelf/tizenshelf-catalog/publish.yml?branch=main&label=publish" alt="Publish status" /></a>
  <a href="https://github.com/tizenshelf/tizenshelf-catalog/actions/workflows/check.yml"><img src="https://img.shields.io/github/actions/workflow/status/tizenshelf/tizenshelf-catalog/check.yml?branch=main&label=CI" alt="CI status" /></a>
  <a href="https://securityscorecards.dev/viewer/?uri=github.com/tizenshelf/tizenshelf-catalog"><img src="https://img.shields.io/ossf-scorecard/github.com/tizenshelf/tizenshelf-catalog?label=OpenSSF%20Scorecard" alt="OpenSSF Scorecard" /></a>
  <a href="https://tizenshelf.github.io/tizenshelf/docs/security-model.html#4-sigstore-keyless-signing"><img src="https://img.shields.io/badge/signed-Sigstore-blue" alt="Signed with Sigstore" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/tizenshelf/tizenshelf-catalog?label=licence" alt="Licence: CC0-1.0" /></a>
</p>

<p align="center">
  <a href="https://tizenshelf.github.io/tizenshelf-catalog/">Live catalog</a> ·
  <a href="https://tizenshelf.github.io/tizenshelf/apps.html">Browse the apps</a> ·
  <a href="https://tizenshelf.github.io/tizenshelf/docs/security-model.html">How it stays safe</a> ·
  <a href="docs/review.md">Review</a> ·
  <a href="CONTRIBUTING.md">Contributing</a> ·
  <a href="SECURITY.md">Security</a>
</p>

<p align="center">
  <img src="https://tizenshelf.github.io/tizenshelf/assets/screens/app-1600.webp" width="800" alt="The TizenShelf app page of a catalog app on a TV." />
</p>

The apps that [TizenShelf](https://github.com/tizenshelf/tizenshelf) offers on
Samsung TVs. Each one is checked before it reaches a TV, in public.

- **One JSON file per app** in [`apps/`](apps), pinned to one version by its
  size and SHA-256 hash.
- **Scanned before it merges:** malware scanners, a static scan, and a run in
  the TV emulator at four dates.
- **Signed without keys:** the `publish` and `timestamp` workflows sign the
  catalog with Sigstore, as themselves on `main`. The TV accepts no other
  signer.
- **Live:** two reviewed apps today, TizenTube and Nuvio. The other apps
  are scanned but not reviewed: they carry the Community badge and stay
  hidden until you allow unreviewed apps. The live catalog is at
  [tizenshelf.github.io/tizenshelf-catalog](https://tizenshelf.github.io/tizenshelf-catalog/).

## Get started

On the TV, open TizenShelf and choose an app. The store reads this catalog by
itself. To add an app to the catalog:

1. Add `apps/<id>.json`. It pins one version: the URL, the size in bytes and
   the SHA-256 hash. [docs/entries.md](docs/entries.md) lists the fields.
2. Open a pull request. The scan runs and posts a review card.
3. The maintainer merges it. The app keeps the Community badge until a
   reviewer has looked at the package and its entry.

The `tizenshelf submit` command of the
[TizenShelf CLI](https://github.com/tizenshelf/tizenshelf/blob/main/docs/developers.md#tizenshelf-submit)
opens the pull request for you.
[CONTRIBUTING.md](CONTRIBUTING.md) explains what the scan and the review
check.

## Badges

| Badge         | What it means                                                                                   |
| ------------- | ----------------------------------------------------------------------------------------------- |
| **Verified**  | Rebuilt from source and identical, clean in the TV emulator, confirmed by its author, approved. |
| **Reviewed**  | Scanned, and a reviewer looked at the package and its entry.                                    |
| **Community** | Scanned, not reviewed. Hidden until you allow unreviewed apps.                                  |

A Community app with a file in `apps/` still gets new versions: the update bot
bumps its entry, and the store offers the update as the app's update setting
says. A Community app that the daily search only found is never updated.

## Report an app

Use the "Report an app" form in the
[issues](https://github.com/tizenshelf/tizenshelf-catalog/issues/new/choose), or
**Report this app** on the TV. A version that proves unsafe is revoked. The
store never offers it again.

## How it stays safe

Each version is pinned by its hash and scanned. Only apps with the Reviewed or
Verified badge had a person look at the package. The workflows sign the catalog with Sigstore, and Rekor logs each
signature in public. The TV checks the signature, the hash and the
revocations before each install.
[How it stays safe](https://tizenshelf.github.io/tizenshelf/docs/security-model.html)
explains each step.

## Help and contributing

- Questions: [SUPPORT.md](SUPPORT.md).
- Propose an app or improve the rules: [CONTRIBUTING.md](CONTRIBUTING.md).
- Vulnerabilities: report them privately, as [SECURITY.md](SECURITY.md) says.
- More documents: [Entries](docs/entries.md) ·
  [Review and merging](docs/review.md) · [For the owner](docs/owner.md) ·
  [Credits](docs/credits.md).

## Licence and credits

The entry data is under [CC0 1.0](LICENSE). The listed apps keep their own
licences. [Credits](docs/credits.md) names the authors of the apps. Not
affiliated with Samsung.
