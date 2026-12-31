# How an app gets in, and how it is taken out

For the author of an app: what happens to your pull request, what the scan
checks, how updates arrive and what each badge means. The rules for a merge
without a reviewer are in [What merges alone](merging.md).

## Propose an app

Open a pull request that adds `apps/<id>.json`. The `<id>` is a lower-case
slug of 3 to 40 characters. The file's `id` is the same. Pin the package
exactly: the URL of one version, its size in bytes and its SHA-256 hash.

[CONTRIBUTING.md](../CONTRIBUTING.md#propose-an-app-to-the-catalog) has the
steps, and [Catalog entries](entries.md) lists every field.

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
4. runs ClamAV, OSV-Scanner and YARA, with the rules in [`yara/`](../yara). A
   package with native files (`.dll`, `.so`) is also read with the public rules
   of [YARA Forge](https://github.com/YARAHQ/yara-forge), at the release that
   `scripts/scan-yara-public.sh` pins;
5. reads the .NET code of a native app with
   [capa](https://github.com/mandiant/capa), which says what the code can do,
   and writes it back as C# with [ILSpy](https://github.com/icsharpcode/ILSpy).
   A reviewer finds the C#, and for an update the difference to the listed
   version, in the `scan-out` artifact of the scan (`<id>.code`,
   `<id>.code.diff`). Nothing of it is run;
6. runs the app in the TV emulator of the TizenShelf repository, with the
   clock at now, +30, +90 and +365 days;
7. rebuilds the app from source, when the entry has a `build` recipe;
8. compares the version with the earlier version.

The workflow `arm` reads the ARM code of a native app (kind `tpk`) at the same
time. It looks only at the functions that start a program, load a library, open
a connection, call the kernel directly or make memory executable, and writes
those back as C with [Ghidra](https://github.com/NationalSecurityAgency/ghidra).
The summary of its run lists each such call with its arguments. For an update
it lists the calls of new and changed functions. The C is in the artifact
`arm-out`. It can take up to two hours. The review card does not wait for it,
but nothing merges before it is green, and it is red when a file cannot be
read. It does not see a call through a pointer; the summary names the functions
that the app can call that way. It also misses code that calls the kernel with
instructions of its own, and code that the app makes or downloads while it runs.
So an empty list does not say that the app is harmless.

In the emulator run, every request to a host that the entry does not
declare is a finding. The date does not matter, and neither does what the
app thinks it runs on.

The scan also asks GitHub and npm itself about the entry's source:

- the owner's numeric id;
- the address and the digest of the release file;
- the commit that a tag points at;
- npm's tarball, integrity and maintainers;
- for a native app, which workflow of its own repository built the file.

The scan never takes these facts from the pull request.

When the `VT_API_KEY` secret is set, the scan also looks up each package on
VirusTotal by its SHA-256 hash. When VirusTotal does not know the package,
the scan downloads it from the entry's public address, checks the pinned
hash and uploads it. Then it waits up to 30 minutes for the analysis. The
comment shows the verdicts of the engines. A package without an analysis is
"not known", not clean.

An engine may not open the package of a native app (`.tpk`). So each program
and library inside it (`.dll`, `.so`) is looked up in the same way, 40 at most
in one run, and uploaded only when VirusTotal does not know it.

An app may ask only for privileges of the public level. The one exception is
TizenShelf's own store: it has `appmanager.certificate`, a partner-level
privilege. With it, the store asks the TV which certificate signed an app
before it updates it. The store's entry lists only the public privileges, and
the review card names this one. For any other app, and for any other privilege
above the public level, the tools refuse the entry or the update waits for a
person.

A bot comment shows the result and sets the label `needs-review`.

The package's own code runs only in the `dynamic` job of the scan workflow.
That job has no secrets. It leaves one JSON file per entry. The review
validates the file as data: exact shape, this entry, this file, all four
clocks. The review, the decision and the merge never run in that job.

### Native apps

A native app (`.tpk`) can reach the TV's debug bridge, and so remove other apps
without a question. The TV does not stop it, and nobody can read its machine
code in full. So the catalog lists one only when its source can be read
instead: GitHub must show that a workflow of the app's own public repository
built this file, on a computer of GitHub. Without that proof the check `scan`
is red, and the pull request cannot merge.

Most authors have nothing to do. When the workflow that builds the app also
uploads it to the release, GitHub's own record of the upload is the proof. A
build attestation is one too. A file that a person uploaded has none: the
author lets the workflow upload it, for example with
`gh release upload "$GITHUB_REF_NAME" App.tpk`.

The proof says where the file was built, not that it is safe. A reviewer reads
the workflow and the source. A library that the repository holds already built,
or that the workflow downloads, has no source to read: ask for it.

## Automatic merge

Moved: [What merges alone](merging.md#automatic-merge). A new app always
needs a reviewer.

## How an update is compared

Moved: [What merges alone](merging.md#how-an-update-is-compared).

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

When the package, the icon or a screenshot cannot be fetched, or YARA or the
review itself fails, the scan did not finish. Then the check `scan` is red and
the card says so. Nothing merges, whoever approves it, until the scan ran to
its end. When an outside service was the cause, the `rerun` workflow runs the
job once more after a few minutes. After that, run the failed job of the `scan`
run by hand. The update bot also scans an update again when `main` moves, but
not one that the owner approved. A scan that finished and found something stays green.

The owner approves the pull request with a review.
[For the owner](owner.md#approval-by-the-owner) lists what the merge needs.

## Updates of the actions

Moved: [For the owner](owner.md#updates-of-the-actions).

## Watching upstream

Moved: [What merges alone](merging.md#watching-upstream).

## Updates

Updates of listed apps normally come from the update bot. Every 15 minutes, a
scheduled workflow asks GitHub and npm for the newest version of every
entry. A TizenShelf release starts it at once. It opens a pull request with the fields that it resolved itself. So
nobody types a hash by hand.

The bot keeps its pull requests current:

- When `main` moved past an open update, for example with a merge or a new
  tools pin, the bot makes the branch again on `main` with the entry resolved
  now. It does this a few minutes after each push to `main`, not only at the next
  look. The scan then runs again by itself. The bot leaves a branch alone when the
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

Moved: [What merges alone](merging.md#urgent-versions).

## Badges in full

- `reviewed`: a reviewer looked at the package and its entry.
- `community`: listed and scanned, but not reviewed in depth. The owner
  approved the listing. Its updates merge alone when they pass every rule
  under [Automatic merge](merging.md#automatic-merge), like the updates of the other badges.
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
goes into `revocations.json` and into the entry's `revoked` list. In the same
pull request, move the entry to another version, or remove the entry. The
`publish` workflow does not sign a catalog that lists a revoked version, so
the `check` workflow refuses a pull request that leaves one listed.

- The catalog publishes the list as a signed part of the catalog, the target
  `revocations.json`.
- The lists can only grow.
- An entry cannot pin a version from either list again.
- The store never offers a revoked version again, as an update or as an
  undo.

Vulnerabilities in TizenShelf itself go to
[its security advisories](https://github.com/tizenshelf/tizenshelf/security/advisories/new),
not here.
