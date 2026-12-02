# For the owner

## Settings the workflows rely on

- Protect `main`: every change through a reviewed pull request, no force
  pushes. There is no signing key; the `publish` and `timestamp` workflows sign
  with Sigstore as themselves on `main` (GitHub OIDC, Fulcio, Rekor), and the
  store accepts no other signer, so whoever can change `main` can sign.
- Protect the `gh-pages` branch: only the signing workflows may push, and no
  force pushes. The jobs verify the site as the TV does before signing over it,
  but a protected branch keeps planted files out in the first place.
- Watch the transparency log: every signature is in Rekor under the identity
  `https://github.com/voidnpe/tizenshelf-catalog/.github/workflows/publish.yml@refs/heads/main`
  (or `timestamp.yml`). One that no workflow run explains means `main` or
  GitHub was abused.
- Environment `catalog-merge` (branch `main` only) holds the TizenShelf GitHub
  App's key (`TIZENSHELF_BOT_PRIVATE_KEY`) and client id
  (`TIZENSHELF_BOT_CLIENT_ID`); the App merges approved pull requests and the
  update bot's changes. The ruleset on `main` asks for the code owner's approval
  of the last push.
- Repository variable `AUTO_MERGE_ENABLED`: unset or anything but `true` keeps
  automatic merging off. Turn it on only after the first pull requests of the
  update bot showed the right report and labels, and only after adding the App
  to the `main` ruleset's bypass list for pull requests (the bot's changes have
  no approval).
- The update bot is the `tizenshelf-update` GitHub App, installed on this
  repository only, with Contents and Pull requests read and write. Its Client ID
  is the variable `UPDATE_APP_CLIENT_ID` and its private key the secret
  `UPDATE_APP_PRIVATE_KEY`, both in the environment `catalog-bump` (branch
  `main` only, no reviewers). It is a different App from the one that merges, so
  the key that opens update pull requests cannot merge them.
- Environment `catalog-virustotal` (branch `main` only, no reviewers) holds
  the secret `VT_API_KEY`, a VirusTotal API key; the free public key is
  enough. Only the lookup step of `report.yml` gets it, and it only looks
  hashes up. Without it the review card says VirusTotal: not configured.
- Repository variables `UPDATE_BOT` (the App's bot login, `<slug>[bot]`) and
  `UPDATE_BOT_ID` (that bot user's numeric id): the rollout stamp and the merge
  rules recognise the bot's commits by them. A pull request opened with the
  default token does not start the scan workflow, so the App's token opens them.

## Going live

The workflows that sign or need the `gh-pages` branch (`publish`, `timestamp`,
`bump`) run only while the repository variable `CATALOG_LIVE` is `true`; it is
set. There are no keys to make or store.

- `gh-pages` holds the signed site and GitHub Pages serves it at
  `https://voidnpe.github.io/tizenshelf-catalog/`, the store's first mirror (the
  second is jsDelivr's copy of `gh-pages`). The branch started as one commit
  with only `.nojekyll`; the first `publish` run writes the targets and the
  timestamp onto it.
- The `gh-pages` ruleset blocks deletion and force pushes. A personal
  repository cannot let only GitHub Actions push to a branch, so any account
  with write access still can; `publish` and `timestamp` verify the site as the
  TV does before they sign over it.
- `publish` and `timestamp` need nothing more. Without `UPDATE_BOT` every entry
  is stamped as approved by a person.
- `bump` needs the `catalog-bump` environment, `UPDATE_BOT` and
  `UPDATE_BOT_ID`, and the report workflow needs `UPDATE_BOT_ID`, before the
  update bot's pull requests work.
