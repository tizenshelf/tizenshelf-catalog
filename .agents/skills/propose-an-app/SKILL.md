---
name: propose-an-app
description: Use when a Samsung TV app or a TizenBrew module must be listed in the TizenShelf store, when an entry in apps/*.json changes, or when an entry needs pictures, a description or hosts.
---

# Propose an app

The app must be open source and made for a Samsung TV. Look first in `apps/` and in the open pull
requests: the catalog also finds apps itself.

1. Get the `tizenshelf` command. It is not on npm: build it from the
   [TizenShelf repository](https://github.com/tizenshelf/tizenshelf/blob/main/docs/developers.md#build-from-source)
   and run `node packages/cli/dist/cli.js`.
2. `tizenshelf check gh/<owner>/<repo>` or `npm/<package>` runs the scan. Read each finding in the
   package's code. ClamAV, OSV, YARA and the emulator run show an error here: only the catalog runs them.
3. `tizenshelf submit <target> --category <name> --summary "<one sentence>" --dry-run` prints the entry.
   It changes nothing.
4. Complete it from what the app's own documents say, with [docs/entries.md](../../../docs/entries.md):
   - `hosts`: only what the app's own code talks to. Say where in the code you saw each one. The report's
     list "Hosts" has every address in the files, also of licences and documents: do not copy it.
   - `requires` and `languages`: only what the documents say.
   - `icon`, `screenshots`: the app's own files. Never draw one and never take them from another app.
   - The summary says what the app does, without praise.
5. The person who proposes the app reads the entry and agrees. Then run `submit` without `--dry-run`. It
   needs their GitHub token in `GITHUB_TOKEN`, and opens a public pull request in their name.
6. Read the review card: skill `read-a-review-card`.

A new app always waits for a reviewer. Do not ask for it again on the pull request.
