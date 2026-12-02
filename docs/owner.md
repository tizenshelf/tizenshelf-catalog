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

Until the owner sets the repository variable `CATALOG_LIVE` to `true`, the
workflows that sign or need the `gh-pages` branch (`publish`, `timestamp`,
`bump`) are skipped, so nothing fails before the catalog is ready. Set it after
`gh-pages` exists and `UPDATE_BOT`, `UPDATE_BOT_ID` and `BUMP_TOKEN` are set
(the update workflows no longer fall back to a default bot login). There are no
keys to make or store.
