# Security

## Report a vulnerability

Report a weakness in the catalog's workflows, scripts, rules or signing
privately, in a GitHub security advisory:
<https://github.com/tizenshelf/tizenshelf-catalog/security/advisories/new>.
Report a weakness in the store or the installers at
<https://github.com/tizenshelf/tizenshelf/security/advisories/new>. Never open a
public issue for a vulnerability.

- We answer within 7 days.
- We send a fix or a plan within 30 days of the report.
- We publish the advisory when the fix is live. We publish it 90 days after
  the report at the latest, unless we agree on another date with you.
- We credit you, unless you ask us not to.

## The catalog's signature

Nobody holds a key that signs the catalog. The `publish` and `timestamp`
workflows sign it on `main`, with Sigstore keyless signing. Every signature
is in the public Rekor log. The store checks each file offline, against
Sigstore's trusted root and that identity.
[How it stays safe](https://tizenshelf.github.io/tizenshelf/docs/security-model.html)
explains each step. [Catalog and trust](https://tizenshelf.github.io/tizenshelf/docs/trust.html#the-catalogs-signature)
says what this trusts, and how to check a file yourself.

## A harmful app

A harmful app in the catalog is not a vulnerability report. Use **Report
this app** on the TV, or the report form in the issues. Say if it is urgent.
A revoked version goes into `revocations.json`. The same pull request moves
the app's entry to another version, or removes the entry. When the catalog is
published, no TV can install the revoked version again.
