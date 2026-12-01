# Openshelf catalog

The list of apps that [Openshelf](https://github.com/voidnpe/openshelf) offers
on Samsung Tizen TVs. Each app is one JSON file in [`apps/`](apps). The files
are published as signed [TUF](https://theupdateframework.io) metadata, so a TV
only installs a package whose size and SHA-256 hash are the ones listed here,
and only from a catalog that was signed by the catalog's keys.

Status: early. The signing keys have not been created yet (see `keys/`), so
nothing is published. Auto-merge is off until dynamic checks exist.

## What an entry says

An entry names the app, where its package comes from (a GitHub release, a git
tag or an npm package, with the numeric owner id or the npm maintainers), the
package's URL, size and SHA-256, the privileges and hosts the scanner found in
it, the lowest Tizen version it runs on, its badge, and when and how it was
approved. The format is checked by the same code that runs on the TV
(`validateEntry` in `@openshelf/core`).

## Propose an app

Open a pull request that adds `apps/<id>.json`, where `<id>` is a lowercase
slug of 3 to 40 characters and the file's `id` is the same. Pin the package
exactly: the URL of one version, its size in bytes and its SHA-256.

Every pull request is scanned without any secret: the package is downloaded,
checked against the pinned size and hash, unpacked, scanned (privileges, hosts,
`eval`, remote scripts, `child_process`, the shared folder, sdbd's port,
obfuscated code, native binaries; every file is read, whatever its name),
run through ClamAV and OSV-Scanner and compared with the earlier version. The
scan also asks GitHub and npm itself about the entry's source (the owner's
numeric id, the release file's address and digest, the commit a tag points at,
npm's tarball, integrity and maintainers) and never takes those facts from the
pull request. A bot comment shows the result and sets the label
`needs-review`.

**Auto-merge is off.** Until the dynamic checks (a run of the package in the TV
harness) exist, a person merges every pull request. The report still says
whether a change "would merge on its own once the dynamic checks exist": that
needs a pull request opened by the update bot (`UPDATE_BOT`, default
`catalog-bot`), for an app a person approved before (a `reviewed` or
`verified` badge), where every entry field except the version pins (the
`source` tag, version, commit and asset, and the `artifact`) is unchanged, the
facts GitHub and npm give match the entry, nothing it asks for or talks to
grew, no scan finding is new (a changed file counts all its findings as new),
ClamAV and OSV are clean, and the revoked versions only grew. A new app, a
change to `rollout` and anything that touches more than app entries always
needs a person.

Updates of listed apps normally come from the bot: a scheduled workflow asks
GitHub and npm for the newest version of every entry and opens a pull request
with the fields it resolved itself, so nobody types a hash by hand.

The `rollout` of an entry (when it was merged, and whether by a person or by
the bot) is written when the catalog is published, from the git history, never
from the entry: a pull request cannot make its own update reach every TV at once.

## Badges

- `reviewed`: a person looked at the package and its entry.
- `community`: listed, scanned, but not reviewed in depth.
- `verified`: the package was rebuilt from its source and the result matches.
  The rebuild check does not exist yet, so no entry can have this badge.

## Report a problem

Open an issue with the "Report an app" form. A version that proves unsafe is
added to `revocations.json` and to the entry's `revoked` list. The list is
published as a signed part of the catalog (the target `revocations.json`), the
lists may only grow, and a version on either list cannot be pinned again; a
revoked version is never offered again, by update or by undo. Vulnerabilities in
Openshelf itself go to its security advisories, not here.

## Credits

[TizenTube](https://github.com/reisxd/TizenTube) and
[TizenBrew](https://github.com/reisxd/TizenBrew) are by reisxd;
[NuvioTVSmart](https://github.com/NuvioMedia/NuvioTVSmart) is by NuvioMedia
(this catalog lists the voidnpe fork's releases).

## Licence

The entry data in this repository is released under
[CC0 1.0](LICENSE). The listed apps keep their own licences.

## For the owner: settings the workflows rely on

- Protect the `gh-pages` branch: only the signing workflows may push, and no
  force pushes. The jobs verify the site against `keys/1.root.json` before
  signing, but a protected branch keeps planted files out in the first place.
- Environment `catalog-signing` (branch `main` only) holds the three online keys.
- Repository variable `UPDATE_BOT`: the login that opens the update pull
  requests. Secret `BUMP_TOKEN`: a token for that account (a pull request opened
  with the default token does not start the scan workflow).
