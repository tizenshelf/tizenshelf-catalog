# Openshelf catalog

The apps [Openshelf](https://github.com/voidnpe/openshelf) offers on Samsung
TVs: one JSON file per app in [`apps/`](apps), pinned to one version and its
SHA-256.

> [!IMPORTANT]
> **Not live yet.** The signing keys have not been made, so nothing is
> published. Automatic merging is built but switched off.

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

The `openshelf submit` command of the
[Openshelf CLI](https://github.com/voidnpe/openshelf/blob/main/docs/developers.md)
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
