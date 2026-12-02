<p align="center">
  <img src="https://voidnpe.github.io/tizenshelf/assets/mark.svg" width="96" height="96" alt="" />
</p>

<h1 align="center">TizenShelf catalog</h1>

<p align="center">
  <b>The signed list of apps that TizenShelf offers on Samsung TVs.</b>
</p>

<p align="center">
  <a href="https://github.com/voidnpe/tizenshelf-catalog/actions/workflows/publish.yml"><img src="https://github.com/voidnpe/tizenshelf-catalog/actions/workflows/publish.yml/badge.svg" alt="Publish" /></a>
  <a href="https://github.com/voidnpe/tizenshelf-catalog/actions/workflows/check.yml"><img src="https://github.com/voidnpe/tizenshelf-catalog/actions/workflows/check.yml/badge.svg" alt="Check" /></a>
  <a href="https://securityscorecards.dev/viewer/?uri=github.com/voidnpe/tizenshelf-catalog"><img src="https://api.securityscorecards.dev/projects/github.com/voidnpe/tizenshelf-catalog/badge" alt="OpenSSF Scorecard" /></a>
  <a href=".github/workflows/publish.yml"><img src="https://img.shields.io/badge/signed-Sigstore-5fdc9f.svg" alt="Signed with Sigstore" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/data-CC0--1.0-blue.svg" alt="Entry data: CC0 1.0" /></a>
</p>

<p align="center">
  <a href="https://voidnpe.github.io/tizenshelf/">TizenShelf</a> ·
  <a href="https://voidnpe.github.io/tizenshelf/apps.html">Browse the apps</a> ·
  <a href="https://voidnpe.github.io/tizenshelf-catalog/">Live catalog</a> ·
  <a href="docs/entries.md">Entries</a> ·
  <a href="docs/review.md">Review</a> ·
  <a href="SECURITY.md">Security</a>
</p>

<p align="center">
  <img src="https://voidnpe.github.io/assets/work/catalog-1600.webp" width="800" alt="The TizenShelf app page of a catalog app on a TV." />
</p>

- **One JSON file per app** in [`apps/`](apps), pinned to one version by its
  size and SHA-256.
- **Scanned before it merges:** malware scanners, a static scan, and a run in a
  TV emulator at four dates.
- **Signed without keys:** the `publish` workflow signs every file with Sigstore
  as itself on `main`, and the TV accepts no other signer.
- **Updated daily:** the update bot opens a pull request when an app releases a
  new version; a person merges it.

## Badges

| Badge         | Means                                                                                                      |
| ------------- | ---------------------------------------------------------------------------------------------------------- |
| **Verified**  | Rebuilt from source and identical, clean in the TV emulator, confirmed by its author, approved by a person |
| **Reviewed**  | A person looked at the package and its entry                                                               |
| **Community** | Listed and scanned, not reviewed in depth                                                                  |

Every version is scanned (malware scanners, a static scan, a run in a TV
emulator at four dates) before it can merge.

## Propose an app

1. Add `apps/<id>.json`, pinning one version: its URL, size in bytes and
   SHA-256. The fields: [docs/entries.md](docs/entries.md).
2. Open a pull request. The scan runs and comments with what it found.
3. A person reviews the new app and merges it.

The `tizenshelf submit` command of the
[TizenShelf CLI](https://github.com/voidnpe/tizenshelf/blob/main/docs/developers.md)
opens the pull request for you. What the scan checks and when a change merges
alone: [docs/review.md](docs/review.md).

## Report a problem

Use the "Report an app" form in the issues. An unsafe version is revoked and
never offered again. Vulnerabilities: [SECURITY.md](SECURITY.md).

## Links

[Entries](docs/entries.md) · [Review and merging](docs/review.md) ·
[For the owner](docs/owner.md) · [Credits](docs/credits.md) ·
[Security](SECURITY.md)

The entry data is released under [CC0 1.0](LICENSE); the listed apps keep their
own licences.
