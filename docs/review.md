# How an app gets in, and how it is taken out

## Propose an app

Open a pull request that adds `apps/<id>.json`. The `<id>` is a lower-case
slug of 3 to 40 characters. The file's `id` is the same. Pin the package
exactly: the URL of one version, its size in bytes and its SHA-256 hash.

## Apps the catalog finds itself

Every day, `discover.yml` runs the searches a person would run: GitHub
repositories with Tizen and Samsung TV topics and words and a `.wgt` in a
release, the community lists of Samsung TV apps, and TizenBrew modules on
npm. Each app it finds gets one verdict in the run's summary:

- `listed` or `open`: the catalog lists it, or a pull request adds it.
- `no`, with the reason: a fork, archived, no open-source licence that
  GitHub recognises, no release in 24 months, a privilege above the public
  level, a scan finding that a person must read first, or a refusal in
  `discovery/refused.json`. A pull request that is closed without a merge
  is a refusal too.
- `propose`: the bot opens one pull request for the app, on the branch
  `discover/add-<id>`. At most five a day; the rest are `later`.

A proposed entry takes the icon from the package's `config.xml`, found in
the repository at the release tag. Without one of 512 pixels or more, it
takes the repository's own icon or logo. Screenshots come from the README
and the release notes, at the commit the search read. Each picture is pinned
by address, size and hash. When the project shows fewer than three, the
emulator takes frames of the running app in the jail of the dynamic run.
These are stored on the branch `screenshots`, not in the pull request, and
marked `"by": "tizenshelf"`.

The same run writes the fields that the tools make, for every listed app
and every open pull request that adds an app: the effects that the scan
finds, and what the entry lacks of the changes, the icon, the screenshots
up to three, the licence and a description. An app without three
screenshots gets frames from the emulator, one time. The run never changes
what an entry installs or what a person wrote. An open pull request that
adds an app gets a new commit on its own branch, so its scan runs again.
One that a person offered also gets the table of facts that a found app
has, made from its entry. A listed app gets its own pull request
`refresh(<id>): metadata` on the branch `refresh/<id>`; it waits for an
approval like any change to an entry. To close it without a merge refuses
the refresh: delete the branch to permit a new one. To refresh all entries now, start `discover.yml` by hand. The
update bot writes the same fields on every new version.

The summary is the repository's own description and the description states
only facts that the tools checked. The reviewer rewrites both in our words
before approving. The category is a guess from the app's words. Nothing in
this flow approves or merges: the owner approves each app as any other.

## The scan

The scan runs on every pull request, without any secret. It:

1. downloads the package and checks the pinned size and hash;
2. unpacks the package;
3. reads every file, whatever its name, for privileges, hosts, `eval`,
   remote scripts, `child_process`, servers, the shared folder, the port of
   the debug bridge (sdbd), obfuscated code and native binaries;
4. runs ClamAV, OSV-Scanner and YARA, with the rules in [`yara/`](../yara);
5. runs the app in the TV emulator of the TizenShelf repository, with the
   clock at now, +30, +90 and +365 days;
6. rebuilds the app from source, when the entry has a `build` recipe;
7. compares the version with the earlier version.

In the emulator run, every request to a host that the entry does not
declare is a finding. The date does not matter, and neither does what the
app thinks it runs on.

The scan also asks GitHub and npm itself about the entry's source:

- the owner's numeric id;
- the address and the digest of the release file;
- the commit that a tag points at;
- npm's tarball, integrity and maintainers.

The scan never takes these facts from the pull request.

When the `VT_API_KEY` secret is set, the scan also looks up each package on
VirusTotal by its SHA-256 hash. When VirusTotal does not know the package,
the scan downloads it from the entry's public address, checks the pinned
hash and uploads it. Then it waits up to 30 minutes for the analysis. The
comment shows the verdicts of the engines. A package without an analysis is
"not known", not clean.

A bot comment shows the result and sets the label `needs-review`.

The package's own code runs only in the `dynamic` job of the scan workflow.
That job has no secrets. It leaves one JSON file per entry. The review
validates the file as data: exact shape, this entry, this file, all four
clocks. The review, the decision and the merge never run in that job.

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
- Nothing that the app asks for or talks to grew (see "How an update is
  compared" below).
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
  below).
- The head commit of the pull request is still the scanned commit.

TizenShelf's own store is the exception that needs no switch: its release
already has the owner's approval. The `release` workflow of
`tizenshelf/tizenshelf` builds it at a tag, and its signing jobs wait for the
owner's "Approve and deploy". When the update bot proposes that release, the
`report` workflow checks that the package's build provenance (Sigstore) names
that workflow at that tag, with this file and hash, and that the owner
approved the run that it names. Then the update counts as approved by the
owner, as if he had approved the pull request. Every other rule above still
holds: the bot's signed commits, only version pins, VirusTotal, the open
issues and the scanned head. The scan's findings are shown on the card, and
do not stop it. To pass this, an attacker needs a release that the owner
deployed, or the owner's account.

A new app always needs a reviewer. So does a change to `rollout`, and any
change outside app entries. When an update does not qualify, the comment on
the pull request lists what blocked it.

The `report` workflow does the merge, with the TizenShelf GitHub App's token.
It checks out no pull request code. It merges exactly the scanned head
commit. It merges only while the default branch is still the branch that the
scan compared against. After a force-push, or when the branch moved on, a
reviewer decides.

Automatic merging works only while the repository variable
`AUTO_MERGE_ENABLED` is `true`. Today it is off. The label then says what
would have happened, and a reviewer merges.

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

## Approval by the owner

The bot comment is a review card. On top it shows the app, the version change
and the decision. When a person must decide, each reason is one sentence below
it, at most three lines. Under "Details" it shows:

- the app's icon, kind and badge;
- one line with every check: privileges and hosts added and removed,
  findings, ClamAV, OSV, YARA, the emulator run and the rebuild;
- links to the release, the upstream diff and the app's pages;
- the full lists: privileges, hosts, the findings by rule with a count (new
  ones first), the scanners and the identity checks.

The workflow also marks the scanned commit with the status `review-card`.

The owner approves the pull request with a review, which is one tap in the
GitHub app. The `merge` workflow then merges it through the API, when all of
these are true:

- that approval is the owner's latest review;
- it is for the current head commit;
- the review card was posted for that commit;
- every check passed. The emulator run may have failed, and the card then
  says so.

A new commit needs a new approval. When an approved change cannot merge, a
comment says why. An approval does not relax the rules above. It is the
reviewer's decision, where the rules leave the decision to a reviewer.

## Updates of the actions

Dependabot updates the actions that the workflows use, once a week, in one
pull request. Every hour, the `merge` workflow merges such a pull request
without a review when all of these are true:

- Dependabot opened it from its `dependabot/github_actions/` branch in this
  repository, into `main`;
- Dependabot wrote every commit, and GitHub verified each signature;
- it changes only files in `.github/workflows/` and `.github/actions/`;
- every check of its head commit passed, `required` included.

While a check runs, it waits. Otherwise it gets the label `needs-review` and a comment
that says why, and the owner decides. To try at once, run `merge` by hand.

## Watching upstream

Every day, `watch.yml` asks GitHub and npm again about every listed app. An
owner, a tag's commit, a release file or an npm maintainer can stop matching
the entry. Then `watch.yml` opens one issue per app, labelled
`upstream-changed`. It writes nothing to `main`. While that issue is open,
update pull requests of that app need a reviewer. A reviewer closes the issue
after a look.

Every week, `rescan.yml` fetches every listed package again. It scans each
one with ClamAV, with signatures fetched that day, and with the YARA rules.
So it can catch a version that was clean when it merged. A match opens one
issue per package and version, labelled `rescan-match`. The issue has the
same effect as `upstream-changed`. A finding that someone already closed is
not reported again.

## Updates

Updates of listed apps normally come from the update bot. Every hour, a
scheduled workflow asks GitHub and npm for the newest version of every
entry. A TizenShelf release starts it at once. It opens a pull request with the fields that it resolved itself. So
nobody types a hash by hand.

The bot keeps its pull requests current:

- When `main` moved past an open update, for example with a merge or a new
  tools pin, the bot makes the branch again on `main` with the entry resolved
  now. It does this a few minutes after each push to `main`, not only once an
  hour. The scan then runs again by itself. The bot leaves a branch alone when the
  owner approved its head, or when it is marked urgent.
- A newer version of an app closes the older pull request of that app, with
  a link to the new one.

The `rollout` of an entry says when it merged, and whether the owner approved
it. An approved version goes to every TV at once. Any other version goes to
the early group after 24 hours and to every TV after 72 hours.

The publish step takes the time from the git history and the approval from
GitHub. A version is approved when the owner merged its pull request, or when
the owner's last review approves the commit that merged. A new version of
TizenShelf itself is also approved when the build provenance of its package
names `release.yml` at its tag, in a run that the owner deployed with "Approve
and deploy". The publish step checks this again with GitHub and Sigstore. The
author, the commit messages and the other fields of the entry do not count. So
a pull request cannot make its own update reach every TV at once.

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

## Badges in full

- `reviewed`: a reviewer looked at the package and its entry.
- `community`: listed and scanned, but not reviewed in depth. The owner
  approved the listing. Its updates merge alone when they pass every rule
  under "Automatic merge", like the updates of the other badges.
- `verified`: all of these are true:
  - The rebuild from the source tag matches the published package in every
    file, apart from signature files and zip timestamps. The rebuild uses the
    entry's `build` recipe: an image pinned by digest, the steps and the
    output file. The steps run with no network.
  - The emulator run is clean.
  - The author confirmed the catalog id in `.tizenshelf/author.json` in their
    repository.
  - A reviewer approved it once.

  The catalog tools refuse the badge without a recipe and the author's
  confirmation.

## Report a problem and revocations

Open an issue with the "Report an app" form. A version that proves unsafe
goes into `revocations.json` and into the entry's `revoked` list.

- The catalog publishes the list as a signed part of the catalog, the target
  `revocations.json`.
- The lists can only grow.
- An entry cannot pin a version from either list again.
- The store never offers a revoked version again, as an update or as an
  undo.

Vulnerabilities in TizenShelf itself go to
[its security advisories](https://github.com/tizenshelf/tizenshelf/security/advisories/new),
not here.
