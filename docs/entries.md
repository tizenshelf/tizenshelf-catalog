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
  pinned the same way. `by` says who made each one: `"project"` (the
  default) for the project's own pictures, `"tizenshelf"` for frames that
  the catalog took of the app in the emulator when the project showed too
  few. The store marks the second kind as not the project's.
- `description`: a few paragraphs in English.
- `localized`: the summary and the description in other languages, keyed by
  language tag (`"it"`, `"pt-BR"`). Use the codes of
  [the store's languages](https://github.com/tizenshelf/tizenshelf/blob/main/packages/store/src/page/lang/index.ts);
  there, `"zh"` is Traditional Chinese. When the English text changes, change
  these too.
- `license` (an SPDX expression) and `links`: `homepage`, `source`,
  `support` (where people get help, such as the issues page) and `privacy`
  (the app's privacy page). Each is an https address. Leave out `homepage`
  when it would be the source address. When the GitHub repository names a
  website, give it as `homepage`.
- `art`: pictures prepared for the store, pinned like the icon. `hero` is a
  1920x1080 JPEG with nothing written in its left 45 %; `card` is an 840x472
  JPEG. Each is at most 400 KiB.
- `tags`: up to eight lower-case search words, such as `"iptv"` or
  `"game-streaming"`. Search also matches the author's name.
- `released`: the day the listed version was released upstream, as
  `"YYYY-MM-DD"`. For an npm package, the day npm published it.
- `listed`: the day the entry first merged into this catalog, as
  `"YYYY-MM-DD"`.
- `changes`: what the listed version changes, in plain text of at most 600
  characters, taken from the upstream release notes. Leave it out when the
  notes say nothing a TV owner can use.
- `requires`: what a person needs besides the TV, from this list:
  `own-server`, `gaming-pc`, `account`, `subscription`, `gamepad`,
  `keyboard`. List only what the app's own documents say it needs, not what
  they recommend.
- `languages`: the languages the app itself offers, as language tags
  (`"en"`, `"pt-BR"`, `"sr-Latn"`).
- `author.url`: a page the author publishes for the project: the project's
  own site, or the page of the organization that owns the repository. Never
  a personal social profile.

Every one of these is optional. A store that does not know a field ignores
it. A change to them alone approves nothing: the version keeps its rollout.

The scan fetches every picture and checks it against its pin.

When the update bot proposes a new version, it fills `released` and
`changes` from the new GitHub release and drops the old ones. Edit
`changes` in review when the notes are long or not about the TV.

## Pictures a badge needs

Prepared art is expected for a reviewed entry, but it is not required yet.
`tizenshelf check --entry` and the review card list what an entry lacks, as
hints that block nothing:

- a reviewed or verified entry should have `art.hero` and at least three
  screenshots;
- a community entry should have at least one screenshot.

Art that an entry gives must be the exact size and within its byte limit.
The scan refuses it otherwise.

## Who lists an app

`author.confirmed` is true only after the author has confirmed the listing.
Until then the store says "Made by NAME. Listed by TizenShelf." instead of
"By NAME". To confirm, the author comments on the entry's pull request from
the GitHub account in `author.github`, or for an npm package from one of its
maintainers' accounts. A reviewer then sets `confirmed` to true.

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

`effects` say what the app does to the TV beyond its privileges. The scan
finds them, and the entry lists exactly what it found:

- `listens`: a service runs a server that other devices can reach (it is
  not bound to the TV's own address alone);
- `home-network`: the app names or reaches a device on the home network;
- `comes-forward`: a service launches an app, for example to bring the app
  back to the front;
- `service`: the app has a service, which runs without its page.

The review card shows them. An update that adds one waits for the owner.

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
