# Tools and skills

Every tool the package registers, by toolset. Each toolset comes with a skill
that tells an agent how to use its tools;
[`settings.md`](settings.md#skills-and-toolsets) says which skills each harness
registers.

## Work (`work`)

On by default. What an agent needs to do a job on the desk.

| Tool                | What it does                                                                                                                                                                                                                                                                                                                                                                                               | Class             |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| `desk_layout_read`  | show the desk as its [layout](layout.md) says it: the root, the areas and all projects this harness may see, who may see each, whether a place has a guide, and where something was left out (`view`); name what a project lacks of its form or holds beside it, and what to look at in the guides: paths that are not there, passages said twice, names of restricted projects, too much length (`check`) | read              |
| `desk_draft_ensure` | open the draft of a job, a folder of its own in the drafts of its project or at the root: use the one that is there, whatever day it started, or make it; the result hands over the guides that hold there and says who may see the place                                                                                                                                                                  | idempotent change |
| `desk_draft_read`   | list the drafts in projects and at the root with their age, size and number of files, filtered, sorted and in pages (`list`), and look inside one: its tree, its largest files, the files in it that harnesses take for instructions, and what a move would break (`view`)                                                                                                                                 | read              |
| `desk_inbox_read`   | list what waits in the inbox with its source, the days it has waited, its size and number of files, filtered, sorted and in pages, with the totals of each source (`list`), and look inside one item as inside a draft (`view`)                                                                                                                                                                            | read              |

## Filing (`filing`)

On by default. Brings what is kept to where it belongs.

| Tool                 | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Class          |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| `desk_draft_promote` | move files, folders and links out of drafts to paths below the kept folders of one project, up to 50 in one call, asking the person every time; a taken name is refused, or the file there goes into the trash first, and an item that reaches a wider audience names it; the result says what stays in each draft they left                                                                                                                                              | administrative |
| `desk_inbox_move`    | move whole items of the inbox, or files, folders and links that lie in one, to paths below one draft that is there or below the kept folders of one project, up to 50 in one call, asking the person every time; a taken name is refused, or the file there goes into the trash first, and an item that reaches a wider audience names it; an item's folder in which nothing is left is taken away, a source's folder never, and the result says what stays in the others | administrative |

## Trash (`trash`)

On by default. Lets go of what is not to be kept, shows what was, and brings it back.
No tool deletes: a person [empties the trash](#emptying-the-trash) with a command.

| Tool                 | What it does                                                                                                                                                                                                                                                      | Class          |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| `desk_trash_add`     | move drafts, things in them, inbox items, entries that the layout does not know in a project and records of projects into the trash of where they lie, up to 50 in one call, asking the person every time; it takes no kept file and no guide, and frees no space | administrative |
| `desk_trash_read`    | list what lies in the trashes with where it lay, its size, when and why it came in and the days since, filtered, sorted and in pages, with the totals (`list`)                                                                                                    | read           |
| `desk_trash_restore` | bring items back from a trash to where they lay, as their records say, up to 50 in one call, asking the person every time; a taken name is refused, or the file there goes into the trash first                                                                   | administrative |

### Emptying the trash

A person runs it in a terminal; it is the one thing in this package that
deletes. `desk_trash_add` gives the command to run, which is:

```sh
npx -y -p @craftsamo/desk-tools@<version> desk-tools-cli trash empty
```

It looks through the trashes and shows by home what lies there: where each item
lay, the day it was let go, and its size and number of files as they are now. It
then asks for the number of items, and deletes them once that is typed. An item
that came or changed while the question was open stays, also where the change
lies deep in a folder. No option answers the question, and an agent can be
[kept from the command](permissions.md#the-command-that-deletes) as well.

The trash of the [records of people](people.md) is taken along where neither
`--project` nor `--no-project` is given and the command may see what is
`restricted`; without that clearance its folder is named as closed, like an area.
It has one line, with no name, file or entry, and the question counts what lies
there. One person can have several versions there, one for each change:

```text
.people: 3 versions of people's records, 4.0 kB, the oldest from 2026-05-12
```

Where something was written into one of them after it was let go, the line ends
in how many are `changed since`. What stays is told as `a record of a person`
with the reason, and what is not taken there by its number alone.

Somebody who asks to be forgotten can be deleted alone. `--person jane-doe`, the
name of the record's file without `.json`, takes the versions of that one record,
whatever state their entries are in, and looks at no other trash. A name that is
spelled as no record there is counts for those that a volume takes it for. What
nobody can make out or read is still counted, since it can be the same person's.
`desk_person_discard`, and `desk_person_read` `discarded` with a `person`, give the
whole command.

What stands behind an item says more of it:

| Mark            | Means                                                                                                     |
| --------------- | --------------------------------------------------------------------------------------------------------- |
| `replaced`      | the file whose place another one took                                                                     |
| `changed since` | something was written there after it was let go, as by a program that still had it open: look at it first |
| `leftover`      | a name that a move gave up; the file has another, so nothing is lost with this one                        |
| `empty`         | the record of a move that was interrupted before the item came                                            |
| `interrupted`   | what is left of an item that an earlier run did not finish                                                |

It takes these options:

| Option                   | What it does                                                                                          |
| ------------------------ | ----------------------------------------------------------------------------------------------------- |
| `--check`                | show the same and delete nothing; the one way to run it without a terminal                            |
| `--project <name>`       | the trash of one project alone                                                                        |
| `--no-project`           | the trashes of the inbox and of the drafts at the root alone                                          |
| `--person <record>`      | only the versions of this record of a person, by the name of its file; needs `--clearance restricted` |
| `--older-than <days>`    | only what was let go at least so many whole days ago, 1 to 3650                                       |
| `--layout-file <path>`   | the [layout](layout.md) of the desk, else as for the tools                                            |
| `--clearance <audience>` | what the command shows and deletes, else as for the tools: what is `restricted` needs `restricted`    |
| `--open-places <places>` | what is open beyond the clearance, as for the [tools](settings.md)                                    |

It ends with 0 when all went, when there was nothing and after `--check`, with 1
when nothing was agreed to or something of it stayed, and with 2 for a mistake
in the command line. Ctrl-C stops it between two files; the next run shows what
is left and asks again. What it does not take it names, for the person to delete
by hand: an entry without a record that can be read, one with a folder that its
permissions close or that lies too deep for the system to give its path, and
whatever somebody put into a trash.

## Projects (`projects`)

Off by default. Says what is [recorded](records.md) of the projects, makes a project and changes what is recorded of one.

| Tool                  | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Class             |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| `desk_project_read`   | list the projects with their other names, what they are, whether they are going on and their organization, filtered by status, organization or repository and in pages, with the names that several projects share, where one of those listed is among them (`list`), and show one by any of its names with its links, who may see it, what other projects have of an owner whose repositories it names, where the clones of its repositories lie on this machine and where a broken record is wrong (`view`)                                                                                                                                                                                                                                                                   | read              |
| `desk_project_ensure` | make a project: its folder in an area, the folders that its form requires and, where a field for it is given, its record, with its repositories by their addresses alone; on a project that is there it adds what is missing and changes nothing else, and it can record a project that has no folder; a name that another project has is refused unless the call allows it, as is one that is not free; it writes no guide and says where the form asks for one that is missing; what it writes is those folders and a new record, never one that is there; the result gives the project as `view` does, with what is recorded of it; a record with repositories has the [links to clones](#keeping-the-links-in-order) put in order with it, in the projects that it concerns | idempotent change |
| `desk_project_edit`   | change what is recorded of a project: its main name and other names, what it is, its organization, its status, its links and the repositories that belong to it, by their addresses alone, without a user or a password; a text that it replaces or clears is named in the call word for word, and a name that another project has is refused unless the call allows it; it writes the record alone, never a folder, keeps the keys that it does not know, and the version before goes into the trash of the records, from where it can be brought back; a change of the repositories has the links to clones put in order with it, in the projects that it concerns                                                                                                            | overwrite         |
| `desk_project_link`   | put the [links to clones](#keeping-the-links-in-order) in order, in one project or in all that this harness may see, after a repository was cloned or a clone moved or removed; a link to a clone that is gone or is not the project's is replaced or taken away, whoever made it, and nothing else is touched; the answer lists each change, the names that are taken and the links that are there although another project has the repository                                                                                                                                                                                                                                                                                                                                 | idempotent change |

### Keeping the links in order

Where the layout names a folder for
[links to clones](layout.md#links-to-them-in-each-project), this command puts
them in order in every project, from the records and the clones that are there.
`desk_project_link` does the same for an agent. A tool that changes the
repositories of a record does it with that change, in the project of the record
and in those that the change takes a repository from or gives one to, and in no
others; no failure there undoes what was recorded. A person runs the command, or a
[service](#by-itself-every-ten-minutes) does:

```sh
npx -y -p @craftsamo/desk-tools@<version> desk-tools-cli links
```

It asks nothing and needs no terminal, since it takes away only what leads to a
clone, or led to one that is gone. It says what it did in each project, then how
many links are in order:

```text
Projects/Acme/github: 2 made, 1 replaced, 1 taken away
  + shop -> /home/jane/Code/github.com/acme/shop
  + web -> /home/jane/Code/github.com/acme/web
  ~ kit -> /home/jane/Code/github.com/acme/kit, led to /home/jane/Old/kit
  - old-site, led to /home/jane/Code/github.com/acme/old-site
  ! notes stays: a folder has the name for github.com/acme/notes
  ! theme is there all the same: Projects/Lamp has github.com/acme/theme, and fewer people may see that project
38 links in 6 projects are in order.
Closed to this command: Home. With --clearance restricted it is looked at as well.
```

A link is there all the same where a project that fewer people may see names
its repository more exactly: the wider project keeps the link, since a link that
went would tell of the other one. Whoever does not mind that leaves the
repository out of the wider project with `!`. `--quiet` does not say this.

Behind that it names what it could not do or see: a repository that gets no
link, since its address gives no name; a folder of links that is no folder;
folders for clones that are not there, and a search that stopped at its limit;
broken records, and areas or folders of records that `Cannot be listed`. While
not every folder for clones could be searched, a link keeps the name it has, so
`acme--shop` stays one while the clone of `beta/shop` is out of reach.

A project that `--open-places` opens although its audience is above the
clearance is named as well, and its links are left alone: the command cannot
know which other projects of that audience name its repositories.

```text
Above the clearance of this command, so their links are left alone:
  Home/Birch
```

It takes these options:

| Option                   | What it does                                                                                                               |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| `--check`                | say what would be done and change nothing                                                                                  |
| `--quiet`                | only the projects in which something was made, replaced, taken away or failed, with the time on a line above; else nothing |
| `--project <name>`       | one project alone, by any of its names                                                                                     |
| `--layout-file <path>`   | the [layout](layout.md) of the desk, else as for the tools                                                                 |
| `--clearance <audience>` | which projects get links, else as for the tools: a `restricted` project needs `restricted`                                 |
| `--open-places <places>` | what is open beyond the clearance, as for the [tools](settings.md); no link changes there                                  |

It ends with 0 when all is done and after `--check`, with 1 when something
failed, and with 2 for a mistake in the command line or a layout that names no
folder for links or none for records. The
[service](#by-itself-every-ten-minutes) gives `--quiet`, so that its log hears of
changes and failures alone; where restricted projects are to have links,
`service install` takes `--clearance restricted`.

#### By itself, every ten minutes

For a service the package is installed for good, not run by `npx`:

```sh
npm install --global @craftsamo/desk-tools@<version>

# Put the links in order at logon and every 10 minutes.
desk-tools-cli service install
desk-tools-cli service status
desk-tools-cli service uninstall
```

| Command                                  | What it does                                                                                                                                                 |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `service install \| uninstall \| status` | registers `links --quiet` as a launchd agent (macOS) or a systemd user unit with a timer (Linux), removes it and leaves the links as they are, or reports it |

`service install` takes `--layout-file`, `--clearance` and `--open-places` as
`links` does, and is refused where `links` would be. It records what they and
their [environment variables](settings.md) say then, so run it again to change
one. `uninstall` and `status` take no option.

- **The service records this package's paths and Node's**, so run
  `service install` again after updating either. Where Node's path holds its
  version, as under a version manager, `service install` records a `node` on
  `PATH` at a path without it that starts the same Node, and warns when there
  is none. That `node` then runs whichever Node the manager makes current.
  `service status` says when the recorded program or script is gone. It warns as
  well where the script lies in npm's cache for `npx`, which npm can clear.
- **On macOS its log is**
  `~/Library/Logs/io.github.craft-agent.desk-tools/links.log`; on Linux,
  `journalctl --user -u <unit>` as `service status` shows, and
  `loginctl enable-linger` keeps it running while you are logged out. What a
  run writes there has its local time on a line above, and a run in which
  nothing changed or failed writes nothing.
- **On macOS, Login Items lists the service as `desk-tools-links`**: the agent
  starts through that launcher script, which `service install` writes to
  `~/Library/Application Support/io.github.craft-agent.desk-tools/` and
  `service uninstall` deletes. Switching the item off there stops the links
  being put in order by themselves.

## People (`people`)

Off by default. Says who somebody is, by what is [recorded](people.md) of them,
records a person, changes what is recorded of one, and lets a record go and
brings it back.
It is personal data, and no tool of another toolset says a word of it.

| Tool                  | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Class             |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| `desk_person_read`    | find everybody that a name or a handle from a message can mean, by a handle or a whole name, with the names of others that hold it, and where nothing matches whole by the hints of a handle on another service or a part of a name (`find`), and list the people there are records of, those who work on one project or your own record alone, in pages (`list`); with the languages to write in, the time zone, projects and the services each has a handle on, with notes only of somebody who is looked up, and with handles only for the services that the call names; a project has the name that its record gives it, and one whose record says it has ended is marked; and list the versions of records in the trash of the records of people, the last one first and in pages (`discarded`), with the command that deletes them, or those of one record alone | read              |
| `desk_person_ensure`  | record a person: the names, handles, languages, time zone, notes and projects that the call gives, and whether the record is your own; a record that is there and says it all stays as it is, and another one is refused; so is a name or a handle that somebody else has, unless the call says that the two are two people; what it writes is a new record, never one that is there                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | idempotent change |
| `desk_person_edit`    | change what is recorded of a person, whom the record's file or a whole name that nobody else has names: the main name, and names, handles, languages, time zone, notes and projects that come or go; what it replaces or takes out is named in the call as the record has it; it keeps the keys that it does not know and the entry of a project that is closed to the harness, and the version before goes into the trash of the records of people                                                                                                                                                                                                                                                                                                                                                                                                                    | overwrite         |
| `desk_person_discard` | move the record of a person, one that was a mistake or is not wanted any more, into the trash of the records of people, asking the person every time; a broken one goes by the name of its file; no project changes; the answer names the other records in which the person still stands, with the services on which each has a handle of theirs and whether a note there names them, the records that are broken, and the command that deletes the versions of this record alone                                                                                                                                                                                                                                                                                                                                                                                      | administrative    |
| `desk_person_restore` | bring a version of a record back from that trash to where it lay, whole, asking the person every time; a record that lies there by now is refused unless the call says to replace it, and then goes into the trash first                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | administrative    |

## Grants (`grants`)

Off by default. Delegates bounded writes for jobs where no person can answer;
see [Writes no one is there to approve](permissions.md#writes-no-one-is-there-to-approve).

| Tool                | What it does                                             | Class          |
| ------------------- | -------------------------------------------------------- | -------------- |
| `desk_grant_create` | ask a person to delegate one tool's writes within limits | administrative |
| `desk_grant_read`   | list grants and their use, or read the usage log         | read           |
| `desk_grant_revoke` | remove a grant so no more calls run under it             | overwrite      |
