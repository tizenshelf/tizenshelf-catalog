# For the owner

For the one person who maintains the catalog: what waits for an approval,
the settings that the workflows need, and the duties that come back.

## What waits for you

The issue "Updates that wait" lists every open update of the update bot,
with the reason it waits in one line. The reason is the one thing that stops
the merge, as the merge itself checks it. It changes by itself every hour. Open
a pull request from the list only to approve it or to read its card. New
apps are not in the list: each one is its own pull request.

When an update starts to wait, a comment on its pull request names your
account, so GitHub tells you within minutes. You hear once per cause: when a
newer version replaces the update and waits for the same reasons, there is no
second comment. Its card says since when the app waits and which version
people still get. After an update of the app merged, the same reason counts as
new.

## Approval by the owner

The bot comment on a pull request is the review card.
[How an app gets in](review.md#approval-by-the-owner) tells what it shows.

The owner approves the pull request with a review, which is one tap in the
GitHub app. The `merge` workflow then merges it through the API, when all of
these are true:

- that approval is the owner's latest review;
- it is for the current head commit;
- the review card was posted for that commit;
- every check passed. The emulator run may have failed, and the card then
  says so.

A new commit needs a new approval. When an approved change cannot merge, a
comment says why. An approval does not relax the rules in
[What merges alone](merging.md). It is the reviewer's decision, where the
rules leave the decision to a reviewer.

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

## Your own changes

GitHub does not let you approve your own pull request. Push your branch, then run the `propose`
workflow from `main` with the branch name and a title. The bot copies the branch to `bot/<branch>`
and opens the pull request, so you can review and approve it, and `merge` merges it. After a new
push to your branch, for example after a rebase, the `pushed` workflow starts `propose` again by
itself. The bot then offers the new head, and that head needs a new approval. If the pull request
still shows the old head, run `propose` by hand again.

## Settings the workflows rely on

- **Protect `main`.** Every change goes through a pull request, and no one
  can force-push. One maintainer merges today, and the ruleset lets an
  admin bypass the approval, so most pull requests merge without a second
  person. There is no signing key. The `publish` and `timestamp` workflows
  sign with Sigstore as themselves on `main` (GitHub OIDC, Fulcio, Rekor).
  The store accepts no other signer. So whoever can change `main` can sign,
  and every signature is public in Rekor.
- **The `gh-pages` branch.** Its ruleset blocks deletion and force pushes.
  The signing workflows publish to it. GitHub cannot limit pushes to these
  workflows while they push with the workflow token, so the branch is not
  what keeps the catalog safe: every TV checks the Sigstore signatures and
  the pinned hashes, and refuses anything a stray push put there.
- **Watch the transparency log.** Fulcio logs every certificate for the
  identity
  `https://github.com/tizenshelf/tizenshelf-catalog/.github/workflows/publish.yml@refs/heads/main`,
  or `timestamp.yml`, and `cert-watch.yml` checks each one against our runs
  every hour (see [Certificate watch](#certificate-watch)). A certificate that
  no workflow run explains means that someone abused `main` or GitHub.
- **Environment `catalog-merge`** (branch `main` only). It holds the
  TizenShelf GitHub App's key (`TIZENSHELF_BOT_PRIVATE_KEY`) and client id
  (`TIZENSHELF_BOT_CLIENT_ID`). The App merges approved pull requests and the
  update bot's changes. The ruleset on `main` asks for the code owner's
  approval of the last push.
- **Repository variable `AUTO_MERGE_ENABLED`.** Unset, or any value but
  `true`, keeps automatic merging off. While it is off, the review card of an
  update bot's pull request lists what would block an automatic merge. Turn
  it on only after all of these:
  - on at least two real updates, the card lists only "Automatic merging is
    switched off" (they would merge);
  - on at least one real update with a real risk, for example new hosts, the
    card names that risk;
  - the TizenShelf App (the one that merges, not the update bot) is on the
    bypass list of the `main` ruleset for pull requests, because the bot's
    changes have no approval.

  Then set the variable to `true` in Settings, Secrets and variables,
  Actions, Variables. To stop it again, delete the variable. New apps, a
  change to `rollout` and any change outside app entries still need your
  approval.
- **The update bot** is the `tizenshelf-update` GitHub App. It is installed
  on this repository only, with Contents and Pull requests read and write.
  - Its Client ID is the variable `UPDATE_APP_CLIENT_ID`.
  - Its private key is the secret `UPDATE_APP_PRIVATE_KEY`.
  - Both are in the environment `catalog-bump` (branch `main` only, no
    reviewers).

  It is a different App from the App that merges. So the key that opens
  update pull requests cannot merge them.

- **Environment `catalog-virustotal`** (branch `main` only, no reviewers).
  It holds the secret `VT_API_KEY`, a VirusTotal API key. The free public key
  is enough (4 requests a minute, 500 a day; a native app takes up to about
  250 when all its files are new, a web app about 4). Only the lookup step of `report.yml` gets
  it. The step looks up hashes, and uploads a package that VirusTotal does
  not know. Every package comes from a public release, so the upload makes
  nothing public that was private. Without the key, the review card says
  "VirusTotal: not configured".
- **Repository variables `UPDATE_BOT` and `UPDATE_BOT_ID`.** `UPDATE_BOT` is
  the App's bot login, `<slug>[bot]`. `UPDATE_BOT_ID` is that bot user's
  numeric id. The rollout stamp and the merge rules find the bot's commits
  by them. A pull request opened with the default token does not start the
  scan workflow. So the App's token opens them.

## Moving the tools pin

The signing workflows build the catalog tools from one pinned tizenshelf commit and use them
only when the build matches `tools.sha256` byte for byte. To move the pin:

1. Change the commit in `publish.yml`, `timestamp.yml`, `bump.yml` (and the scan workflows and
   `waiting-list.yml`).
2. On your own computer, check out that commit, run `npm ci --ignore-scripts && npm run build`,
   then `scripts/pack-tools.sh <checkout> tools.tar` from this repository, and write the
   SHA-256 of `tools.tar` into `tools.sha256`.
3. The `tools` check rebuilds it on GitHub and must agree.

## Going live

The catalog is live. The workflows that sign, or need the `gh-pages`
branch, run only while the repository variable `CATALOG_LIVE` is `true`.
These are `publish`, `timestamp` and `bump`. The variable is set. There are
no keys to make or store.

- `gh-pages` holds the signed site. GitHub Pages serves it at
  `https://tizenshelf.github.io/tizenshelf-catalog/`, the store's first mirror.
  The second mirror is jsDelivr's copy of `gh-pages`.
- The branch started as one commit with only `.nojekyll`. The first
  `publish` run wrote the targets and the timestamp onto it.
- The `gh-pages` ruleset blocks deletion and force pushes. Any account with
  write access can still push to it. `publish` and `timestamp` verify the
  site as the TV does before they sign over it, and the TV verifies it
  again.
- `publish` and `timestamp` need nothing more. `publish.yml` holds the
  owner's numeric account id, `OWNER_ID`: only what that account merges or
  approves goes to every TV at once.
- `bump` needs the `catalog-bump` environment, `UPDATE_BOT` and
  `UPDATE_BOT_ID`. The `report` workflow needs `UPDATE_BOT_ID`. The update
  bot's pull requests work only after both are set.

## Certificate watch

`cert-watch.yml` runs every hour once the catalog is live. A signature the store
accepts needs a Fulcio certificate for one of the catalog's identities, and
Fulcio logs every certificate it issues in its Certificate Transparency log
(`ctfe.sigstore.dev/2022`) before handing it out. The watch reads that whole log
from where the last run stopped (about 125000 certificates an hour; one hour
takes under a minute) and checks each certificate for the identity: the run it
names must be a `publish.yml`, `timestamp.yml` or `recovery.yml` run on `main`
of this repository, at the commit the certificate names, and the certificate
must be issued while that run ran. Every `timestamp.yml` run in the part read
must show up in it, which proves the watch reads the log Fulcio writes to.

What it does not see: a certificate from a Fulcio that was itself broken into
and left the log out, and a signature made inside one of our own runs (its
certificate names that run). Rekor itself is not searched: its index cannot be
asked by workflow, and it grows ten times faster than one run can read.

When a certificate has no such run, the log cannot be read or has not grown
for six hours, or the watch falls more than six hours behind, the run fails
and the alarm workflow lists cert-watch in its "Automation status" issue. The
run's log names the log entries. A batch with an unexplained certificate is
never passed, so every run fails until it is dealt with. If the checkpoint is lost (an Actions cache unused for a week), run the
workflow by hand with `start` set to the last index a run reported, or to `now`.
An unexplained certificate means someone signed as the catalog outside its
workflows. Stop the signing workflows (unset `CATALOG_LIVE`), find out how,
and follow
[trust recovery](https://github.com/tizenshelf/tizenshelf/blob/main/docs/security/trust-recovery.md).
