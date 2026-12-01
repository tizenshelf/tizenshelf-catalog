# Openshelf catalog

The list of apps that [Openshelf](https://github.com/voidnpe/openshelf) offers
on Samsung Tizen TVs. Each app is one JSON file in [`apps/`](apps). The files
are published as signed [TUF](https://theupdateframework.io) metadata, so a TV
only installs a package whose size and SHA-256 hash are the ones listed here,
and only from a catalog that was signed by the catalog's keys.

Status: early. The signing keys have not been created yet (see `keys/`), so
nothing is published. Automatic merging is built but switched off (see
"For the owner" below).

## What an entry says

An entry names the app, where its package comes from (a GitHub release, a git
tag or an npm package, with the numeric owner id or the npm maintainers), the
package's URL, size and SHA-256, the privileges and hosts the scanner found in
it, the lowest Tizen version it runs on, its badge, and when and how it was
approved. The format is checked by the same code that runs on the TV
(`validateEntry` in `@openshelf/core`).

An entry can also describe the app to people. None of this changes what
the app may do:

- `icon`: the app's own icon, a PNG of at most 256 KiB and 64 to 2048
  pixels a side, pinned like the package (`url` over https, `sha256`,
  `size`). The TV downloads it once, checks it and keeps it; an installed
  app shows it on the TV's home screen too.
- `screenshots`: up to eight PNG or JPEG pictures of at most 1 MiB each,
  pinned the same way.
- `description`: a few paragraphs in English; `localized` holds the
  summary and description in other languages, keyed by language tag
  (`"it"`, `"pt-BR"`).
- `license` (an SPDX expression) and `links` (`homepage`, `source`).

The scan fetches every picture and checks it against its pin.

## Hosts

`hosts` are the hosts the app declares: a widget's `<access>` origins
(`"*"` when it allows every site), or for a module the hosts its own code
talks to, checked by a person. They are also the only hosts a packed
module may reach. Addresses that merely appear in the files (licence
links, documentation, test fixtures) are not hosts; the scan report lists
them as a hint, nothing more.

`observedHosts` are the hosts the dynamic run saw the app reach, at every
clock setting together, without the website's own `siteHosts`. The scan
report prints the list to copy; while it is missing a host the run
reached, the change needs a person. The store shows people the declared
hosts, the observed ones and a site modification's `siteHosts`, each as
its own group.

## Propose an app

Open a pull request that adds `apps/<id>.json`, where `<id>` is a lowercase
slug of 3 to 40 characters and the file's `id` is the same. Pin the package
exactly: the URL of one version, its size in bytes and its SHA-256.

Every pull request is scanned without any secret: the package is downloaded,
checked against the pinned size and hash, unpacked, scanned (privileges, hosts,
`eval`, remote scripts, `child_process`, the shared folder, sdbd's port,
obfuscated code, native binaries; every file is read, whatever its name),
run through ClamAV, OSV-Scanner and YARA ([`yara/`](yara)), run in the public
Tizen emulator of the Openshelf repository with the clock at now, +30, +90 and
+365 days (every request to a host the entry does not declare is a finding,
whatever the date and whatever the app thinks it runs on), rebuilt from source
when the entry has a `build` recipe, and compared with the earlier version. The
scan also asks GitHub and npm itself about the entry's source (the owner's
numeric id, the release file's address and digest, the commit a tag points at,
npm's tarball, integrity and maintainers) and never takes those facts from the
pull request. A bot comment shows the result and sets the label
`needs-review`.

**Auto-merge.** A change merges without a person only when all of this holds:
the pull request was opened by the update bot (matched by its numeric user id,
`UPDATE_BOT_ID`, with no default: unset means nothing merges) from one of its
`bump/...` branches in this repository, every commit authored and committed by
it, and touches nothing but app entries; the app was approved by a
person before (a `reviewed` or `verified` badge); every entry field except the
version pins (the `source` tag, version, commit and asset, and the `artifact`)
is unchanged; the facts GitHub and npm give match the entry; nothing it asks for
or talks to grew and no scan finding is new (a changed file counts all its
findings as new); the dynamic run is clean at every clock setting; YARA has no
new match; ClamAV and OSV are clean; the revoked versions only grew; no
`upstream-changed` issue is open for the entry (see below); and the pull
request's head commit is still the commit that was scanned. A new app, a
change to `rollout` and anything that touches more than app entries always
needs a person. When the update bot's change does not qualify, the comment on
the pull request lists what blocked it.

The package's own code runs only in the `dynamic` job of the scan workflow: no
secrets, and it leaves one JSON file per entry that the review validates as data
(exact shape, this entry, this file, all four clocks). The review, the decision
and the merge never run in that job.

The merge is done by the `report` workflow, which checks out no pull request
code. It fast-forwards the default branch to exactly the scanned commit through
the API; after a force-push, or if the branch moved on, the API refuses and a
person decides. It only happens while the repository variable `AUTO_MERGE_ENABLED` is
`true`; otherwise the label says what would have happened and a person merges.

Every day `watch.yml` asks GitHub and npm again about every listed app. If an
owner, a tag's commit, a release file or an npm maintainer no longer matches
what the entry pins, it opens one issue per app labelled `upstream-changed`
and writes nothing to `main`. While that issue is open the app's update pull
requests need a person. Closing the issue says someone looked.

Updates of listed apps normally come from the bot: a scheduled workflow asks
GitHub and npm for the newest version of every entry and opens a pull request
with the fields it resolved itself, so nobody types a hash by hand.

The `rollout` of an entry (when it was merged, and whether by a person or by
the bot) is written when the catalog is published, from the git history, never
from the entry: a pull request cannot make its own update reach every TV at once.

## Badges

- `reviewed`: a person looked at the package and its entry.
- `community`: listed, scanned, but not reviewed in depth.
- `verified`: the package was rebuilt from its source tag (the entry's `build`
  recipe: an image pinned by digest, the steps, the output file; the steps run
  with no network) and every file matches the published one (signature files and
  zip timestamps aside), the dynamic run is clean, the author confirmed the
  catalog id in `.openshelf/author.json` in their repository, and a person
  approved it once. The catalog tools refuse to list the badge without a recipe
  and the author's confirmation.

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
[Moonlight Tizen](https://github.com/brightcraft/moonlight-tizen) is by
brightcraft, a port of Moonlight ChromeOS by the Moonlight project;
[Jellyfin for Tizen](https://github.com/jellyfin/jellyfin-tizen) is by the
Jellyfin project, in the builds of
[jeppevinkel](https://github.com/jeppevinkel/jellyfin-tizen-builds);
[Twellie](https://github.com/nkatchik/smarttv-twitch) is by nkatchik;
[StremioK](https://github.com/Kepler75/StremioK) is by Kepler75;
[Free My TV](https://github.com/simbasjungles/free-my-tv) is by
simbasjungles; [OpenIPTV](https://github.com/shayanline/OpenIPTV) is by
shayanline; [FAKE-08 for Samsung TVs](https://github.com/giobauermeister/fake08_tv)
is by Giovanni Bauermeister, on FAKE-08 by jtothebell.

## Licence

The entry data in this repository is released under
[CC0 1.0](LICENSE). The listed apps keep their own licences.

## For the owner: settings the workflows rely on

- Protect the `gh-pages` branch: only the signing workflows may push, and no
  force pushes. The jobs verify the site against `keys/1.root.json` before
  signing, but a protected branch keeps planted files out in the first place.
- Environment `catalog-signing` (branch `main` only) holds the three online keys.
- Repository variable `AUTO_MERGE_ENABLED`: unset or anything but `true` keeps
  automatic merging off. Turn it on only after the first pull requests of the
  update bot showed the right report and labels. It needs workflow permission to
  write contents and to run workflows, and a branch protection that lets the
  workflow token merge.
- Repository variable `UPDATE_BOT_ID`: the update bot account's numeric user id
  (no default). Merging needs a branch protection that lets the workflow token
  update the default branch by fast-forward.
- Repository variable `UPDATE_BOT`: the login that opens the update pull
  requests. Secret `BUMP_TOKEN`: a token for that account (a pull request opened
  with the default token does not start the scan workflow).

## Site modifications and `siteHosts`

An entry for a site modification (`tizenbrew-mods`) may list `siteHosts`: the
hosts the website itself uses (for YouTube: the video servers, `gstatic.com`
and so on). In the dynamic run the module's script is injected into the site;
page traffic to `siteHosts` is allowed, traffic the module's own script starts
must stay in `hosts`. Changing `siteHosts` changes the entry, so it needs a
person.

## Going live

Until the owner sets the repository variable `CATALOG_LIVE` to `true`, the
workflows that need the signing keys or the `gh-pages` branch (`publish`,
`timestamp`, `bump`) are skipped, so nothing fails before the key ceremony.
Set it after the root is committed, `gh-pages` exists, the `catalog-signing`
environment holds the keys, and `UPDATE_BOT`, `UPDATE_BOT_ID` and `BUMP_TOKEN`
are set (the update workflows no longer fall back to a default bot login).
