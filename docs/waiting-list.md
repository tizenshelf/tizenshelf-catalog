# The list of waiting apps

<https://raw.githubusercontent.com/tizenshelf/tizenshelf-catalog/waiting/waiting.json>
lists every open pull request that adds or changes one app. The store's
section for developers can show all of them with one request. Without the
list, a TV must ask GitHub several times for each app, and GitHub answers 60
requests an hour.

**Nobody approved these apps.** The file is not signed, and the signed
catalog does not name it. A program that reads it must:

- check each `entry` again, as it checks any entry;
- install a package only when its size and its hash are the ones in the entry;
- ignore `badge` and `rollout` in the entry: the author of the pull request
  wrote them;
- show every text as plain text.

## The format

| Field    | What it is                                                              |
| -------- | ----------------------------------------------------------------------- |
| `format` | `1`. It changes when a reader of the old format would read a wrong list |
| `about`  | One sentence for a person who opens the file                            |
| `made`   | When the list was made (UTC)                                            |
| `left`   | How many apps are not in the list because it is full (500)              |
| `apps`   | The rows, the newest pull request first                                 |

A row:

| Field     | What it is                                                                                                                                                                                                                                                                                                                         |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pull`    | The number of the pull request                                                                                                                                                                                                                                                                                                     |
| `title`   | Its title, at most 120 characters                                                                                                                                                                                                                                                                                                  |
| `author`  | The GitHub account that opened it. `ghost` when the account is deleted                                                                                                                                                                                                                                                             |
| `opened`  | When it was opened                                                                                                                                                                                                                                                                                                                 |
| `draft`   | `true` while its author still works on it. A draft can be tried                                                                                                                                                                                                                                                                    |
| `commit`  | Its newest commit when the list was made                                                                                                                                                                                                                                                                                           |
| `id`      | The app's id. Missing with `several` and `name`                                                                                                                                                                                                                                                                                    |
| `change`  | `new` or `update`                                                                                                                                                                                                                                                                                                                  |
| `card`    | The [review card](review.md#approval-by-the-owner) in short: the number of `findings`, their [`kinds`](#kinds-of-findings), what `clamav`, `osv`, `yara` and the `emulator` said, [`emulatorKinds`](#kinds-of-findings), `virustotal` (or `null` without a result), and `reasons`: up to six sentences on why a person must decide |
| `entry`   | The [entry](entries.md) at `commit`. Its icon is an address and a hash, as in every entry                                                                                                                                                                                                                                          |
| `picture` | For an app without an icon: the path of a small picture of its first screenshot, on the same branch. Missing when there is none                                                                                                                                                                                                    |
| `blocked` | Why the app cannot be tried: a `code` and a `text`                                                                                                                                                                                                                                                                                 |

A row has `entry` or `blocked`, never both. With `entry`, the scan read
exactly that commit: the entry was valid, and the package had the pinned size
and hash. That does not mean that the scan found nothing: read `card`.

| `code`        | When                                                                           |
| ------------- | ------------------------------------------------------------------------------ |
| `several`     | It changes more than one file, for example two entries                         |
| `name`        | The file's name is not a valid app id                                          |
| `renamed`     | It renames an entry                                                            |
| `not-scanned` | There is no review card for its newest commit yet, for example after a push    |
| `scan-failed` | The scan could not read the entry, the package or the pictures                 |
| `entry`       | The entry is over 32 KiB, is not JSON, or its `id` is not the name of its file |

### Kinds of findings

`card.kinds` has a number for each kind that the scan found in the package, for
example `{"loopback":3,"other":1}`. The numbers together are `findings`.

| Kind                | What the scan saw                                          |
| ------------------- | ---------------------------------------------------------- |
| `eval`              | `eval` in the code                                         |
| `new-function`      | A function made from text                                  |
| `dynamic-code`      | Another way to run text as code                            |
| `dynamic-require`   | A module loaded by a name that the code computes           |
| `remote-script`     | A script loaded while the app runs                         |
| `child-process`     | It starts other programs                                   |
| `websocket`         | A live connection                                          |
| `server`            | It opens a port                                            |
| `loopback`          | The TV's own address                                       |
| `sdbd`              | The port or the protocol of the TV's debug bridge          |
| `shared-folder`     | The folder that apps share                                 |
| `partner-privilege` | A privilege above the public level                         |
| `background-start`  | A start feature in `config.xml`                            |
| `obfuscation`       | Code that a person cannot read                             |
| `native-binary`     | A native program                                           |
| `binary-data`       | A file that is not text and not a known picture or sound   |
| `unreadable-config` | A `config.xml` that the scan could not read                |
| `other`             | A rule that is not in this table, or not named in the card |

`card.emulatorKinds` has what the scan saw when the app ran in the emulator, for
example `{"crash":3}`. The emulator runs the app at four clock settings (now,
and 30, 90 and 365 days ahead), and the number says at how many of them it was
seen. It is `{}` when nothing was found.

| Kind              | What the emulator saw                          |
| ----------------- | ---------------------------------------------- |
| `undeclared-host` | It asked a host that the entry does not name   |
| `remote-script`   | It loaded a script from the internet           |
| `cpu-hog`         | It kept the processor busy                     |
| `sdbd`            | It talked to the port of the TV's debug bridge |
| `crash`           | It or its service crashed                      |
| `other`           | A kind that is not in this table               |

## The small pictures

`https://raw.githubusercontent.com/tizenshelf/tizenshelf-catalog/waiting/` and
the row's `picture` give a JPEG of at most 300 pixels a side and 16 KiB. Its
name is the hash of the screenshot, so one name always has the same picture.

A screenshot is a stranger's file. The job `pictures` therefore cannot write
anything:

1. It fetches each screenshot that has no small picture yet. It takes only a
   PNG or JPEG of at most 1 MiB and 4096 pixels a side with the hash in the
   entry.
2. A browser draws it small. Each picture has a browser and a jail of its own
   (`scripts/jail.sh`), without a network, for at most 30 seconds.

The job `list` does not decode a picture. It takes only a plain JPEG of the
right size, under the name of a screenshot that the list needs. A picture that
cannot be made, or is nearly empty, has a mark, `<hash>.refused`, and is not tried again. When
an app leaves the list, its picture leaves the branch. The log of `pictures`
names each picture that was left out and why.

A pull request is not in the list when it changes no file in `apps/`, when it
only deletes an entry, or when it is not for `main`.

## How to read it

The address can give an answer that is up to 5 minutes old
(`cache-control: max-age=300`). It has an `etag`: send it back as
`If-None-Match`, and an unchanged list costs an empty answer (304).

- After a 429 or any other error, show the last list that you have and its
  age. Do not ask again for at least 5 minutes, or for as long as
  `Retry-After` says. Without a list, say so and ask GitHub's API.
- When `made` is more than 12 hours ago, say that the list is old. The apps in
  it can still be tried, but the pull request can be closed or changed.

## How it is kept up

The workflow `waiting-list` runs `scripts/waiting-list.js`:

- when `report` has written a review card;
- when `publish` ends, because a merge takes an app off the list;
- every hour. This removes a pull request that was closed without a merge.

Each run reads every open pull request again: two requests for 100 of them,
two for their entries, one for the pictures on the branch, and three to write.
So one place makes the rows, and a run that failed needs no repair. The job
`pictures` reads the same first. It installs a browser only when a picture is
new, and the list goes out also when that job fails.

The file has its own branch, `waiting`, so that it can never stop the signed
catalog on `gh-pages`. Each run replaces the branch with one new commit: it
keeps no history. When GitHub's API fails, the run fails and the old list
stays. The "Automation status" issue names the workflow when its last run
failed or when its schedule stops.

To see what is wrong, read the log of the last `waiting-list` run, then run
the workflow by hand. The tests are `node --test scripts/waiting-*.test.js`.
