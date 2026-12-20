---
name: read-a-review-card
description: Use when the bot posted a review card on a pull request of the TizenShelf catalog, when a check there is red, or when an update did not merge by itself.
---

# Read a review card

The card is the bot's comment. It belongs to one commit: after a push, wait for the new one.

1. The line with the checks comes first. Open the details of each one that is not clean.
2. A finding is a place to look at, not a verdict. Open the file in the package and say what the code
   does there. The common ones:
   - a privilege or a host was added: which feature needs it?
   - `eval`, a remote script or obfuscated code: what runs, and who can change it?
   - `listens`, `home-network`, `comes-forward`: what can the app do to the TV or to the network?
   - an undeclared host in the emulator run: the app talks to it, so add it to `hosts` or remove the call.
3. "Not known" at VirusTotal means that nobody sent the file there. It does not mean clean.
4. "Blocked" lists why the change does not merge alone. [docs/merging.md](../../../docs/merging.md) has the
   full list. A new app and a new privilege always wait for a person.
5. Fix the cause in the app or in the entry, then push. Do not remove a finding by hiding the code.

Report what you read in the code, and separately what the card says. Only a reviewer approves.
