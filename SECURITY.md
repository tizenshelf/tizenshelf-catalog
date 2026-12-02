# Security

## Reporting a vulnerability

Report a weakness in the catalog's workflows, scripts, rules or signing
privately through a GitHub security advisory:
<https://github.com/voidnpe/tizenshelf-catalog/security/advisories/new>. A
weakness in the store or the installers goes to
<https://github.com/voidnpe/tizenshelf/security/advisories/new>. Please do not
open public issues for vulnerabilities.

You get an answer within 7 days, and a fix or a plan within 30 days of the
report. We publish the advisory when the fix is live, at the latest 90 days
after the report unless we agree on another date with you, and credit you
unless you ask us not to.

## The catalog's signature

No one holds a key that signs the catalog. The `publish` and `timestamp`
workflows sign it with Sigstore keyless signing as themselves on `main`, every
signature is in the public Rekor log, and the store checks each file offline
against Sigstore's roots and that identity. What this trusts and how to check
a file yourself:
<https://github.com/voidnpe/tizenshelf/blob/main/SECURITY.md#the-catalogs-signature>.

## A harmful app

An app in the catalog that misbehaves is not a vulnerability report: use
"Report an app" in the store or the report form in the issues, and say if it
is urgent. A revoked version is listed in `revocations.json` and can never be
installed again.
