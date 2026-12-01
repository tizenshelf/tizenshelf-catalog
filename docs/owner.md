# For the owner

## Settings the workflows rely on

- Protect the `gh-pages` branch: only the signing workflows may push, and no
  force pushes. The jobs verify the site against `keys/1.root.json` before
  signing, but a protected branch keeps planted files out in the first place.
- Environment `catalog-signing` (branch `main` only) holds the three online keys.
- Environment `catalog-merge` (branch `main` only) holds the Openshelf GitHub
  App's key (`OPENSHELF_BOT_PRIVATE_KEY`) and client id
  (`OPENSHELF_BOT_CLIENT_ID`); the App merges approved pull requests and the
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
workflows that need the signing keys or the `gh-pages` branch (`publish`,
`timestamp`, `bump`) are skipped, so nothing fails before the key ceremony.
Set it after the root is committed, `gh-pages` exists, the `catalog-signing`
environment holds the keys, and `UPDATE_BOT`, `UPDATE_BOT_ID` and `BUMP_TOKEN`
are set (the update workflows no longer fall back to a default bot login).
