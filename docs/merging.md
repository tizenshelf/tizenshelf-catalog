# What merges alone

For a reviewer, and for anyone who wants to know why an update waits: the
rules for a merge without a reviewer, how an update is compared with the
approved version, and what makes an update wait.
[How an app gets in](review.md) has the scan and the badges.

## Automatic merge

A change merges without a reviewer only when all of these are true:

- The update bot opened the pull request. The bot is matched by its numeric
  user id, `UPDATE_BOT_ID`. There is no default: when it is unset, nothing
  merges.
- The pull request comes from one of the bot's `bump/...` branches in this
  repository.
- The bot authored every commit, and GitHub verified each commit's
  signature. The bot makes its commits through GitHub's API, so GitHub's
  account `web-flow` commits and signs them. The committer is the bot or
  `web-flow`.
- The pull request changes only app entries.
- The app is listed already. The owner approved it when it was added, so
  an app with any badge (`community`, `reviewed` or `verified`) qualifies.
- Only the version pins changed: the `source` tag, version, commit and
  asset, and the `artifact`. Every other field is the same.
- The facts from GitHub and npm match the entry.
- Nothing that the app asks for or talks to grew (see [How an update is
  compared](#how-an-update-is-compared)).
- No new scan finding is of a rule that the approved version did not have. A
  new finding of a rule that it had is a note on the card: a rebuilt bundle
  quotes its code again in every release.
- The emulator run is clean at every clock setting.
- YARA has no new match. ClamAV and OSV are clean.
- For the store's own entry (`tizenshelf`), when the release's `SHA256SUMS`
  carries the signature of the store's release workflow for that tag and
  lists the file, YARA matches, scan findings and new hosts are notes. The
  store talks to the TV's installer by design. New privileges still wait.
- No VirusTotal engine flags the package. When the lookup is set up, it did
  not fail and VirusTotal has an analysis of every package. A package without
  an analysis after the upload and 30 minutes waits for a person.
- The revoked versions only grew.
- No `upstream-changed` or `rescan-match` issue is open for the entry (see
  [Watching upstream](#watching-upstream)).
- The head commit of the pull request is still the scanned commit.

TizenShelf's own store is the exception that needs no switch: its release
already has the owner's approval. The `release` workflow of
`tizenshelf/tizenshelf` builds it at a tag, and its signing jobs wait for the
owner's "Approve and deploy". When the update bot proposes that release, the
`report` workflow checks that the package's build provenance (Sigstore) names
that workflow at that tag, with this file and hash, and that the owner
approved the run that it names. Then the update counts as approved by the
owner, as if he had approved the pull request. These rules still hold: the
bot's signed commits from its own branch, only app entries, VirusTotal, the
open issues and the scanned head. The scan's own answer does not stop it. So
its findings, and a change of a field that is not a version pin, are shown on
the card and do not wait. To pass this, an attacker needs a release that the
owner deployed, or the owner's account.

A new app always needs a reviewer. So does a change to `rollout`, and any
change outside app entries. The one exception is a clean Dependabot update of
the actions, which also covers the workflows that sign the catalog. See
[Updates of the actions](owner.md#updates-of-the-actions). When an update does
not qualify, the comment on the pull request lists what blocked it.

The `report` workflow does the merge, with the TizenShelf GitHub App's token.
It checks out no pull request code. It merges exactly the scanned head
commit. It merges only while the default branch is still the branch that the
scan compared against. After a force-push, or when the branch moved on, a
reviewer decides.

Automatic merging works only while the repository variable
`AUTO_MERGE_ENABLED` is `true`, as it is today. When it is off, the label
says what would have happened, and a reviewer merges.

## How an update is compared

Each rule compares the update with the version that the owner already
approved. A rule lets a change through only where a stronger check shows
that the change gives the app no new reach.

- **Hosts in code and hosts in text.** A host in code (a request, a script
  source, an import) is a host that the app talks to. A host only in a link
  (`href`) or in a document (readme, licence, text file) is shown as a note.
  Why this is safe: the store repacks every app so that on the TV it can open
  only the hosts of its entry. A link does not change that list. A host that
  moves from a link into code is new and waits.
- **New domains.** A new host of a domain that the app already used (for
  example `cdn.example.org` next to `api.example.org`) is a note. A new domain
  waits. The domain comes from the public suffix list, so on shared domains
  such as `github.io` every name is its own owner: `b.github.io` is new next
  to `a.github.io`. To reach a new owner, an attacker needs a new domain, and
  that waits.
- **Names that cannot exist.** A new name under `.example`, `.invalid` or
  `.test` is a note. Why this is safe: these endings are kept free for
  examples (RFC 2606). Nobody can register such a name, so nobody receives
  what is sent to it. `example.com` is a real host and waits.
- **Hosts accepted for every app.** [accepted-hosts.json](../accepted-hosts.json)
  lists hosts that the owner accepted once for all apps, each with what it
  gives out and why. A new host that is on the list is a note. Why this is
  safe: the list has exact names only, and no host where a stranger can get an
  account and read what is sent there: no storage, no API, no redirector. The
  scan reads the list from `main`, never from the pull request. A change to the
  list needs the owner's review, as every change outside app entries does.
- **The TV itself.** `localhost` and `127.0.0.1` are the TV, not a host. The
  scan still shows each new local address as a `loopback` finding.
- **The home network.** Private addresses (`10.x`, `172.16-31.x`, the `192.168` range,
  `.local` names) reach devices in the home: a PC, a NAS, a router. An update
  that starts to reach them waits, unless the entry says that the app needs
  an own server or a gaming PC (`requires`). The store page shows that need.
  An app that reached the home network before keeps doing so without a wait.
- **Servers on the TV.** A server that the app starts lets other devices, or
  other apps, reach it. The scan quotes each one with the interface that it
  binds (`0.0.0.0` is every network). A new server waits.
- **Hosts that the emulator run reached.** The entry's `observedHosts` lists
  them. An update waits when the run reaches a domain that neither `hosts`
  nor `observedHosts` has. An entry without the list waits until a person
  adds it once, from the list that the report prints.
- **Findings.** A finding is the code that it quotes, wherever it is. A
  bundle's file names change with every build, and so do the short names
  that a minifier gives. For findings whose meaning is the address or script
  that they quote (`loopback`, `remote-script`, `websocket`, obfuscated
  code), names of up to three letters compare as one. For `eval` and the
  rules like it, the quote must be the same. Any new quote waits.
- **Binary files.** A native or WebAssembly file is new when its bytes
  changed, whatever its name. A changed binary waits, because the scan cannot
  read it.
- **YARA.** A match is new when the rule matches bytes that it did not match
  before. A renamed file with the same bytes is not new.

The report lists the notes under "Seen, and not a reason to wait", so a
person can still read them.

## Watching upstream

Every day, `watch.yml` asks GitHub and npm again about every listed app. An
owner, a tag's commit, a release file or an npm maintainer can stop matching
the entry. Then `watch.yml` opens one issue per app, labelled
`upstream-changed`. It does the same when GitHub or npm does not give the
listed release on two days in a row. It writes nothing to `main`. While that
issue is open, update pull requests of that app need a reviewer. A reviewer
closes the issue after a look.

Every week, `rescan.yml` fetches every listed package again. It scans each
one with ClamAV, with signatures fetched that day, and with the YARA rules.
So it can catch a version that was clean when it merged. A match opens one
issue per package and version, labelled `rescan-match`. The issue has the
same effect as `upstream-changed`. A finding that someone already closed is
not reported again.

## Urgent versions

A reviewer can mark the listed version of an app as urgent, for example
because it fixes a security problem:

```json
"urgent": { "version": "v1.5.6", "reason": "Fixes a problem that shows your password." }
```

- `version` is exactly the version that the entry lists.
- `reason` is one line in plain English, at most 120 characters. People read
  it on the TV.

The store then asks about this update each time it opens. It never installs
the update without an answer.

Only a person can set `urgent`. To mark an update of the update bot urgent,
the owner adds the label `urgent` to its pull request, then comments one line,
`Urgent: <reason>`. The comment starts the `urgent` workflow, which writes the field for the listed
version, and the scan runs again; the owner approves the pull request as usual.
The label and the comment count only from the owner's account. On any other
pull request of the update bot, the scan fails when the entry has `urgent`, so
that pull request cannot merge. The store ignores `urgent` on a version that
the owner did not approve. The next version that the bot proposes drops it.
Stores up to 0.7.0 ignore it.
