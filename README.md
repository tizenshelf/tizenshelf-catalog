# TizenShelf catalog

The apps [TizenShelf](https://github.com/voidnpe/tizenshelf) offers on Samsung
TVs: one JSON file per app in [`apps/`](apps), pinned to one version and its
SHA-256.

The signed catalog is served from
[voidnpe.github.io/tizenshelf-catalog](https://voidnpe.github.io/tizenshelf-catalog/)
and its jsDelivr mirror. Every file carries a Sigstore signature from this
repository's `publish` workflow. Automatic merging is built but switched off:
a person merges every change.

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
