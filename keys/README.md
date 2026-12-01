# Public keys

The public halves of the catalog's signing keys go here after the key
ceremony: `root-tpm.pub.pem`, `root-cold.pub.pem` and one `online-<role>.pub.pem`
for targets, snapshot and timestamp. Only public keys are ever committed.

Until the ceremony has run, nothing in this folder is a real key and the
catalog is not published.

`1.root.json`, the first root metadata signed in the ceremony, is also committed
here: the publish and re-sign jobs verify the published site against it before
they sign anything over it. It is public.
