# Catalog entries

Each app is one JSON file in [`apps/`](../apps). The files are published in
catalog metadata signed with [Sigstore](https://www.sigstore.dev) by this
repository's publish workflow, so a TV only installs a package whose size and
SHA-256 hash are the ones listed here, and only from a catalog that workflow
signed on `main`.

## What an entry says

An entry names the app, where its package comes from (a GitHub release, a git
tag or an npm package, with the numeric owner id or the npm maintainers), the
package's URL, size and SHA-256, the privileges and hosts the scanner found in
it, the lowest Tizen version it runs on, its badge, and when and how it was
approved. The format is checked by the same code that runs on the TV
(`validateEntry` in `@tizenshelf/core`).

An entry can also describe the app to people. None of this changes what
the app may do:

- `icon`: the app's own icon, a PNG of at most 256 KiB and 64 to 2048
  pixels a side, pinned like the package (`url` over https, `sha256`,
  `size`). The TV downloads it once, checks it and keeps it; an installed
  app shows it on the TV's home screen too.
- `screenshots`: up to eight PNG or JPEG pictures of at most 1 MiB each,
  pinned the same way.
- `description`: a few paragraphs in English; `localized` holds the
  summary and description in other languages, keyed by language tag
  (`"it"`, `"pt-BR"`).
- `license` (an SPDX expression) and `links` (`homepage`, `source`).

The scan fetches every picture and checks it against its pin.

## Hosts

`hosts` are the hosts the app declares: a widget's `<access>` origins
(`"*"` when it allows every site), or for a module the hosts its own code
talks to, checked by a person. They are also the only hosts a packed
module may reach. Addresses that merely appear in the files (licence
links, documentation, test fixtures) are not hosts; the scan report lists
them as a hint, nothing more.

`observedHosts` are the hosts the dynamic run saw the app reach, at every
clock setting together, without the website's own `siteHosts`. The scan
report prints the list to copy; while it is missing a host the run
reached, the change needs a person. The store shows people the declared
hosts, the observed ones and a site modification's `siteHosts`, each as
its own group.

## Site modifications and `siteHosts`

An entry for a site modification (`tizenbrew-mods`) may list `siteHosts`: the
hosts the website itself uses (for YouTube: the video servers, `gstatic.com`
and so on). In the dynamic run the module's script is injected into the site;
page traffic to `siteHosts` is allowed, traffic the module's own script starts
must stay in `hosts`. Changing `siteHosts` changes the entry, so it needs a
person.
