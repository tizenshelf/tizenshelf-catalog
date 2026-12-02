# How an app gets in, and how it is taken out

## Propose an app

Open a pull request that adds `apps/<id>.json`, where `<id>` is a lowercase
slug of 3 to 40 characters and the file's `id` is the same. Pin the package
exactly: the URL of one version, its size in bytes and its SHA-256.

Every pull request is scanned without any secret: the package is downloaded,
checked against the pinned size and hash, unpacked, scanned (privileges, hosts,
`eval`, remote scripts, `child_process`, the shared folder, sdbd's port,
obfuscated code, native binaries; every file is read, whatever its name),
run through ClamAV, OSV-Scanner and YARA ([`yara/`](../yara)), run in the public
Tizen emulator of the TizenShelf repository with the clock at now, +30, +90 and
+365 days (every request to a host the entry does not declare is a finding,
whatever the date and whatever the app thinks it runs on), rebuilt from source
when the entry has a `build` recipe, and compared with the earlier version. The
scan also asks GitHub and npm itself about the entry's source (the owner's
numeric id, the release file's address and digest, the commit a tag points at,
npm's tarball, integrity and maintainers) and never takes those facts from the
pull request. When the `VT_API_KEY` secret is set, each package is also looked
up on VirusTotal by its SHA-256 (never uploaded); the comment shows the
engines' verdicts, and a package VirusTotal has not seen is "not known", not
clean. A bot comment shows the result and sets the label `needs-review`.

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
new match; ClamAV and OSV are clean; no VirusTotal engine flags the package
and the lookup, when set up, did not fail; the revoked versions only grew; no
`upstream-changed` or `rescan-match` issue is open for the entry (see below); and the pull
request's head commit is still the commit that was scanned. A new app, a
change to `rollout` and anything that touches more than app entries always
needs a person. When the update bot's change does not qualify, the comment on
the pull request lists what blocked it.

The package's own code runs only in the `dynamic` job of the scan workflow: no
secrets, and it leaves one JSON file per entry that the review validates as data
(exact shape, this entry, this file, all four clocks). The review, the decision
and the merge never run in that job.

The merge is done by the `report` workflow, which checks out no pull request
code, with the TizenShelf GitHub App's token. It merges exactly the scanned head
commit, and only while the default branch is still the one the scan compared
against; after a force-push, or if the branch moved on, a person decides. It only
happens while the repository variable `AUTO_MERGE_ENABLED` is `true`; otherwise
the label says what would have happened and a person merges.

**Approval by the owner.** The bot comment is a review card: the app's icon,
name, kind and badge, the version change, one line with every check
(privileges and hosts added and removed, findings, ClamAV, OSV, YARA, the dynamic
run, the rebuild), links to the release, the upstream diff and the app's pages,
and the details below. The workflow also marks the scanned commit with the
status `review-card`. The owner approves the pull request with a review (one tap
in the GitHub app); the `merge` workflow then merges it through the API when that
approval is the owner's latest review, it is for the current head commit, the
review card was posted for that commit and every check passed (the dynamic run
may have failed; the card then says so). A new commit needs a new approval. When
an approved change cannot merge, a comment says why. Nothing here relaxes the
rules above: an approval is the person's decision that the rules leave to a person.

Every day `watch.yml` asks GitHub and npm again about every listed app. If an
owner, a tag's commit, a release file or an npm maintainer no longer matches
what the entry pins, it opens one issue per app labelled `upstream-changed`
and writes nothing to `main`. While that issue is open the app's update pull
requests need a person. Closing the issue says someone looked.

Every week `rescan.yml` fetches every listed package again and scans it with
ClamAV, with signatures fetched that day, and the YARA rules, so a version that
was clean when it merged can still be caught. A match opens one issue per
package and version labelled `rescan-match`, with the same effect as
`upstream-changed`; a finding someone already closed is not reported again.

Updates of listed apps normally come from the bot: a scheduled workflow asks
GitHub and npm for the newest version of every entry and opens a pull request
with the fields it resolved itself, so nobody types a hash by hand.

The `rollout` of an entry (when it was merged, and whether by a person or by
the bot) is written when the catalog is published, from the git history, never
from the entry: a pull request cannot make its own update reach every TV at once.

## Badges in full

- `reviewed`: a person looked at the package and its entry.
- `community`: listed, scanned, but not reviewed in depth.
- `verified`: the package was rebuilt from its source tag (the entry's `build`
  recipe: an image pinned by digest, the steps, the output file; the steps run
  with no network) and every file matches the published one (signature files and
  zip timestamps aside), the dynamic run is clean, the author confirmed the
  catalog id in `.tizenshelf/author.json` in their repository, and a person
  approved it once. The catalog tools refuse to list the badge without a recipe
  and the author's confirmation.

## Report a problem and revocations

Open an issue with the "Report an app" form. A version that proves unsafe is
added to `revocations.json` and to the entry's `revoked` list. The list is
published as a signed part of the catalog (the target `revocations.json`), the
lists may only grow, and a version on either list cannot be pinned again; a
revoked version is never offered again, by update or by undo. Vulnerabilities in
TizenShelf itself go to its security advisories, not here.
