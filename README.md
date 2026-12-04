<div align="center">

<img src="https://raw.githubusercontent.com/tizenshelf/tizenshelf-catalog/main/docs/assets/mark.png" width="88" height="88" alt="TizenShelf logo" />

# TizenShelf catalog

The signed list of apps that TizenShelf installs on Samsung TVs.

[![Apps in the catalog](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Ftizenshelf.github.io%2Ftizenshelf-catalog%2Fcounts.json&query=%24.apps&label=apps)](https://tizenshelf.github.io/tizenshelf/apps.html)
[![Reviewed apps](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Ftizenshelf.github.io%2Ftizenshelf-catalog%2Fcounts.json&query=%24.reviewed&label=reviewed)](https://tizenshelf.github.io/tizenshelf/apps.html)
[![Publish](https://img.shields.io/github/actions/workflow/status/tizenshelf/tizenshelf-catalog/publish.yml?branch=main&label=publish)](https://github.com/tizenshelf/tizenshelf-catalog/actions/workflows/publish.yml)
[![Last change](https://img.shields.io/github/last-commit/tizenshelf/tizenshelf-catalog?label=last%20change)](https://github.com/tizenshelf/tizenshelf-catalog/commits/main)
[![OpenSSF Scorecard](https://img.shields.io/ossf-scorecard/github.com/tizenshelf/tizenshelf-catalog?label=OpenSSF)](https://securityscorecards.dev/viewer/?uri=github.com/tizenshelf/tizenshelf-catalog)
[![Licence](https://img.shields.io/github/license/tizenshelf/tizenshelf-catalog?label=licence)](LICENSE)

</div>

![The TizenTube page in the TizenShelf store on a TV: its version, size and review, what it can access, and the line from its source to your TV.](https://raw.githubusercontent.com/tizenshelf/tizenshelf-catalog/main/docs/assets/app.jpg)

Each app is one JSON file in [`apps/`](apps) that pins one version of the app
by its size and SHA-256 hash. Every proposed version is scanned: malware
scanners, a static scan, and a run in the TV emulator at four dates. After a
merge, the `publish` and `timestamp` workflows sign the catalog with
Sigstore, as themselves on `main`; the TV accepts no other signer. The
[TizenShelf](https://github.com/tizenshelf/tizenshelf) store reads the
published catalog at
[tizenshelf.github.io/tizenshelf-catalog](https://tizenshelf.github.io/tizenshelf-catalog/).

TizenTube and Nuvio are reviewed today. `apps/tizenshelf.json` is the store's
own entry, so that installed stores can update themselves; the counts above
leave it out. The other apps are scanned but not reviewed: they carry the
Community badge and stay hidden on the TV until you allow unreviewed apps.

## Who it is for

- People with TizenShelf on their TV. The store reads this catalog by
  itself; there is nothing to do here.
- Authors who want their TV app or TizenBrew module in TizenShelf.
- Anyone who wants to check what the catalog lists and how it was reviewed.

## Add an app

1. Add `apps/<id>.json`. It pins one version: the URL, the size in bytes and
   the SHA-256 hash. [docs/entries.md](docs/entries.md) lists the fields.
2. Open a pull request. The scan runs and posts a review card.
3. The maintainer merges it. The app keeps the Community badge until a
   reviewer has looked at the package and its entry.

The `tizenshelf submit` command of the
[TizenShelf CLI](https://github.com/tizenshelf/tizenshelf/blob/main/docs/developers.md#tizenshelf-submit)
does steps 1 and 2 for you. [CONTRIBUTING.md](CONTRIBUTING.md) explains what
the scan and the review check.

## Badges

- **Verified**: rebuilt from source and identical, clean in the TV emulator,
  confirmed by its author, and approved by a reviewer.
- **Reviewed**: scanned, and a reviewer looked at the package and its entry.
- **Community**: scanned, not reviewed. Hidden on the TV until you allow
  unreviewed apps.

## How updates are reviewed

Every day the update bot asks GitHub and npm for the newest version of each
app and opens a pull request that changes only the version pins. Each one is
scanned like a new app. An update of a Reviewed or Verified app may merge
without a person only when nothing it asks for or talks to grew and every
scan is clean; automatic merging is off today, so a reviewer merges each one.
A new app always needs a reviewer. Every week all listed packages are scanned
again, and a match blocks further automatic updates of that app.
[Review and merging](docs/review.md) has every rule.

A Community app still gets new versions: the update bot bumps its entry, and
the store offers the update as the app's update setting says.

## Report an app

Use the "Report an app" form in the
[issues](https://github.com/tizenshelf/tizenshelf-catalog/issues/new/choose), or
**Report this app** on the TV. A version that proves unsafe is revoked. The
store never offers it again.

## How it stays safe

Only apps with the Reviewed or Verified badge had a person look at the
package. Rekor, Sigstore's public log, records each signature of the
catalog. The TV checks the signature, the hash and the revoked versions
before each install.
[How it stays safe](https://tizenshelf.github.io/tizenshelf/docs/security-model.html)
explains each step.

## Where to go next

- The [live catalog](https://tizenshelf.github.io/tizenshelf-catalog/) and the
  [list of apps](https://tizenshelf.github.io/tizenshelf/apps.html).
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
