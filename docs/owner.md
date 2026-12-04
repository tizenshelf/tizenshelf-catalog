# For the owner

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
- **Watch the transparency log.** Rekor holds every signature under the
  identity
  `https://github.com/tizenshelf/tizenshelf-catalog/.github/workflows/publish.yml@refs/heads/main`,
  or `timestamp.yml`. A signature that no workflow run explains means that
  someone abused `main` or GitHub.
- **Environment `catalog-merge`** (branch `main` only). It holds the
  TizenShelf GitHub App's key (`TIZENSHELF_BOT_PRIVATE_KEY`) and client id
  (`TIZENSHELF_BOT_CLIENT_ID`). The App merges approved pull requests and the
  update bot's changes. The ruleset on `main` asks for the code owner's
  approval of the last push.
- **Repository variable `AUTO_MERGE_ENABLED`.** Unset, or any value but
  `true`, keeps automatic merging off. Turn it on only after both of these:
  - the first pull requests of the update bot showed the right report and
    labels;
  - the App is on the bypass list of the `main` ruleset for pull requests,
    because the bot's changes have no approval.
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
  is enough. Only the lookup step of `report.yml` gets it, and the step only
  looks up hashes. Without the key, the review card says "VirusTotal: not
  configured".
- **Repository variables `UPDATE_BOT` and `UPDATE_BOT_ID`.** `UPDATE_BOT` is
  the App's bot login, `<slug>[bot]`. `UPDATE_BOT_ID` is that bot user's
  numeric id. The rollout stamp and the merge rules find the bot's commits
  by them. A pull request opened with the default token does not start the
  scan workflow. So the App's token opens them.

## Moving the tools pin

The signing workflows build the catalog tools from one pinned tizenshelf commit and use them
only when the build matches `tools.sha256` byte for byte. To move the pin:

1. Change the commit in `publish.yml`, `timestamp.yml`, `bump.yml` (and the scan workflows).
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
- `publish` and `timestamp` need nothing more. Without `UPDATE_BOT`, every
  entry is stamped as approved by a reviewer.
- `bump` needs the `catalog-bump` environment, `UPDATE_BOT` and
  `UPDATE_BOT_ID`. The `report` workflow needs `UPDATE_BOT_ID`. The update
  bot's pull requests work only after both are set.

## Rekor monitor

`rekor-monitor.yml` runs every hour once the catalog is live. It reads the
public Rekor log from where the last run stopped and finds every signature
made as one of this repository's workflows. For each one, it checks that a
`publish.yml` or `timestamp.yml` run on `main` of this repository made it.

When a signature has no such run, or the log cannot be read, the run fails and
opens the issue "Rekor monitor: a catalog signature needs a look". An
unexplained signature means someone signed as the catalog outside its
workflows. Stop the signing workflows (unset `CATALOG_LIVE`), find out how,
and follow
[trust recovery](https://github.com/tizenshelf/tizenshelf/blob/main/docs/security/trust-recovery.md).
