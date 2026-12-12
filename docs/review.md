# How an app gets in, and how it is taken out

## Propose an app

Open a pull request that adds `apps/<id>.json`. The `<id>` is a lower-case
slug of 3 to 40 characters. The file's `id` is the same. Pin the package
exactly: the URL of one version, its size in bytes and its SHA-256 hash.

## The scan

The scan runs on every pull request, without any secret. It:

1. downloads the package and checks the pinned size and hash;
2. unpacks the package;
3. reads every file, whatever its name, for privileges, hosts, `eval`,
   remote scripts, `child_process`, the shared folder, the port of the debug
   bridge (sdbd), obfuscated code and native binaries;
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
- Nothing that the app asks for or talks to grew.
- No scan finding is new. A changed file counts all its findings as new.
- The emulator run is clean at every clock setting.
- YARA has no new match. ClamAV and OSV are clean.
- No VirusTotal engine flags the package. When the lookup is set up, it did
  not fail and VirusTotal has an analysis of every package. A package without
  an analysis after the upload and 30 minutes waits for a person.
- The revoked versions only grew.
- No `upstream-changed` or `rescan-match` issue is open for the entry (see
  below).
- The head commit of the pull request is still the scanned commit.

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

## Approval by the owner

The bot comment is a review card. It shows:

- the app's icon, name, kind and badge, and the version change;
- one line with every check: privileges and hosts added and removed,
  findings, ClamAV, OSV, YARA, the emulator run and the rebuild;
- links to the release, the upstream diff and the app's pages;
- the details, below.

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

Updates of listed apps normally come from the update bot. Every day, a
scheduled workflow asks GitHub and npm for the newest version of every
entry. It opens a pull request with the fields that it resolved itself. So
nobody types a hash by hand.

The `rollout` of an entry says when it merged, and whether the owner approved
it. An approved version goes to every TV at once. Any other version goes to
the early group after 24 hours and to every TV after 72 hours.

The publish step takes the time from the git history and the approval from
GitHub. A version is approved when the owner merged its pull request, or when
the owner's last review approves the commit that merged. The author, the
commit messages and the entry itself do not count. So a pull request cannot
make its own update reach every TV at once.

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
the owner adds the label `urgent` to its pull request and comments one line,
`Urgent: <reason>`. The `urgent` workflow then writes the field for the listed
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
