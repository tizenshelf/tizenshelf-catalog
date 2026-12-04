# Catalog entries

Each app is one JSON file in [`apps/`](../apps). This repository's
`publish` workflow puts the files into catalog metadata and signs it with
[Sigstore](https://www.sigstore.dev). A TV installs a package only when its
size and SHA-256 hash are the ones listed here. It accepts only a catalog
that the workflow signed on `main`.

## What an entry says

An entry gives:

- the app's name;
- where its package comes from: a GitHub release, a git tag or an npm
  package, with the numeric owner id or the npm maintainers;
- the package's URL, size and SHA-256 hash;
- the privileges and hosts that the scan found in it;
- the lowest Tizen version that it runs on;
- its badge, and when and how a reviewer approved it.

The same code that runs on the TV checks the format: `validateEntry` in
`@tizenshelf/core`.

An entry can also describe the app to people. These fields do not change
what the app may do:

- `icon`: the app's own icon. A PNG of at most 256 KiB, 512 to 2048 pixels a
  side, pinned like the package (`url` over https, `sha256`, `size`). The TV
  downloads it once, checks it and keeps it. An installed app also shows it
  on the TV's home screen.
- `screenshots`: up to eight PNG or JPEG pictures of at most 1 MiB each,
  pinned the same way.
- `description`: a few paragraphs in English.
- `localized`: the summary and the description in other languages, keyed by
  language tag (`"it"`, `"pt-BR"`).
- `license` (an SPDX expression) and `links` (`homepage`, `source`).

The scan fetches every picture and checks it against its pin.

## Hosts

`hosts` are the hosts that the app declares:

- for a widget, its `<access>` origins (`"*"` when it allows every host);
- for a module, the hosts that its own code talks to. A reviewer checks
  them.

A packed module can reach only these hosts. Addresses that only appear in
the files are not hosts: licence links, documents, test fixtures. The scan
report lists them as a hint, nothing more.

`background` lists the start features of a widget's own `config.xml` that the
store keeps when it repacks the app. Without it, the store removes them all:

- `app-control`: the app's `tizen:app-control` hooks, for example a picked
  Smart Hub tile that reaches the running app;
- `preview`: the `use.preview` metadata for Smart Hub preview tiles;
- `prelaunch`: the `prelaunch.support` metadata;
- `service-start`: a service's `on-boot` and `auto-restart`.

List only what the app's own `config.xml` has and needs. Any change to the
list needs a reviewer.

`observedHosts` are the hosts that the app reached in the emulator run, at
all clock settings together. They do not include the website's own
`siteHosts`. The scan report prints the list to copy. While the list misses
a host that the run reached, the change needs a reviewer. The store shows
three groups: the declared hosts, the observed hosts and a site
modification's `siteHosts`.

## Site modifications and `siteHosts`

An entry for a site modification (`tizenbrew-mods`) can list `siteHosts`.
These are the hosts that the website itself uses, for example YouTube's video
servers and `gstatic.com`. In the emulator run, the module's script runs
inside the site. The page can reach `siteHosts`. Requests that the module's
own script starts must stay in `hosts`. A change to `siteHosts` changes the
entry, so it needs a reviewer.
