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
- Repository variable `UPDATE_BOT_ID`: the update bot account's numeric user id
  (no default).
- Repository variable `UPDATE_BOT`: the login that opens the update pull
  requests. Secret `BUMP_TOKEN`: a token for that account (a pull request opened
  with the default token does not start the scan workflow).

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
- `bump` needs `UPDATE_BOT` and `BUMP_TOKEN`, and the report workflow needs
  `UPDATE_BOT_ID`, before the update bot's pull requests work.
