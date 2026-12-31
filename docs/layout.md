# The layout

One JSON file says what the desk is: where it lies, what its folders are
called, who may see what, and what a project holds. Every harness on the
machine reads the same file, and only a person writes it. The
[conventions](conventions.md#the-layout) give the reasons.

The tools look for it at `$XDG_CONFIG_HOME/desk-tools/layout.json`, else at
`~/.config/desk-tools/layout.json`. The setting [`layout_file`](settings.md)
names another file, and the file may be a link. Without one that can be read and
is valid, no tool does anything. A change applies from the next call on.

## Making one

At a terminal, run:

```sh
npx -y -p @craftsamo/desk-tools desk-tools-cli init
```

It asks where the desk is or should be, which folders at its root group the
projects, and who may see each of them and the inbox. It then shows the file
and the folders, and writes nothing before you agree. It makes only what is
missing: nothing that exists is moved, renamed, changed or given another mode,
so a second run changes nothing. The root, what is `restricted` and the folders of
the records are made for your account alone.

To run it without questions, give the answers as flags:

```sh
npx -y -p @craftsamo/desk-tools desk-tools-cli init \
  --root ~/Desk --area Projects --area Home=restricted --inbox private --yes
```

`--area` may be given more than once, and an area without `=<audience>` is
`private`, as is an inbox without `--inbox`. `--layout-file <path>` names
another file than the one above.

`init --check` writes nothing. It says whether the file is valid and which of
its folders are not there; on a terminal it shows each place that is wrong. Its
exit code is 0 when the tools can work with the desk, also while a folder is not
there yet, 1 when they cannot, and 2 for a wrong option.

You can as well write the file by hand and then run `init`, which makes the
folders that it names, the desk's root included. The projects that the file
lists are yours to make.

## An example

```json
{
  "version": 1,
  "root": "~/Desk",
  "drafts": { "folder": "drafts" },
  "inbox": { "folder": "inbox", "audience": "restricted" },
  "trash": { "folder": ".trash" },
  "records": { "folder": ".records" },
  "form": { "kept": ["docs", "data", "assets"], "other": ["README.md"] },
  "areas": [
    {
      "name": "Projects",
      "projects": [
        { "name": "Acme", "audience": "shared" },
        { "name": "Merger", "audience": "restricted", "folder": "none" }
      ]
    },
    {
      "name": "Home",
      "audience": "restricted",
      "projects": [
        { "name": "Garden", "audience": "private", "form": { "kept": ["plans"] } },
        { "name": "Archive", "form": "free" }
      ]
    }
  ]
}
```

It describes a tree such as this one:

```text
~/Desk
├── AGENTS.md         what holds for the whole desk
├── drafts/           the drafts of jobs that no single project owns
├── inbox/            incoming files, in a folder per source
├── .records/         what is recorded of the projects
│   └── Projects/
│       ├── Acme.json
│       └── Merger.json   closed, also now that the project has no folder
├── Projects/
│   ├── Acme/         may be shown to the people who work on it
│   │   ├── AGENTS.md what differs in this project
│   │   ├── drafts/   the drafts of its jobs
│   │   └── docs/     a kept folder
│   └── Beta/         needs no entry: private, like its area
└── Home/             closed to every harness that is not given it
    ├── Garden/       open to every agent all the same
    └── Archive/      closed, and in a form of its own
```

## The keys

| Key                  | Type             | Meaning                                                                           |
| -------------------- | ---------------- | --------------------------------------------------------------------------------- |
| `$schema`            | text             | for your editor; no tool reads it                                                 |
| `version`            | number, required | the version of the format, `1`                                                    |
| `root`               | path, required   | the desk's folder: absolute, or with `~/` in front for the home directory         |
| `drafts.folder`      | name, required   | the folder that holds the drafts, at the root and in each project                 |
| `drafts.audience`    | audience         | who may see the drafts at the root                                                |
| `inbox.folder`       | name, required   | the folder at the root where incoming files wait                                  |
| `inbox.audience`     | audience         | who may see the inbox                                                             |
| `trash.folder`       | name, required   | the folder for discarded items: at the root, in the inbox, the records, a project |
| `records.folder`     | name             | the folder at the root that holds the records of projects; else there are none    |
| `people.folder`      | name             | the folder at the root that holds the records of people; else there are none      |
| `clones`             | list of paths    | folders off the desk that hold clones of repositories, or are one; at most 20     |
| `clone_links.folder` | name             | the folder in each project that holds links to its clones; else there are none    |
| `guide`              | name             | the file whose instructions hold where it lies; `AGENTS.md` unless given          |
| `form`               | form             | what a project holds                                                              |
| `areas`              | list, required   | the folders at the root that group projects                                       |
| `areas[].name`       | name, required   | the area's folder                                                                 |
| `areas[].audience`   | audience         | who may see its projects, where a project has no mark of its own                  |
| `areas[].form`       | form             | what differs from the desk's form in this area                                    |
| `areas[].projects`   | list             | the projects that differ from their area; no other needs an entry                 |

An entry of `projects` has the `name` of the project's folder, and what differs
there: an `audience`, a `form`, or both. With `"folder": "none"` the project may
be without its folder, and the entry says who may see its record. How to write the
record [of a project](records.md) and [of a person](people.md) is on pages of
their own.

A key that is not in the table makes the file invalid, since a misspelt one
would otherwise do nothing without a word. So does a key that one object gives
twice: a parser keeps the last alone, and the marks in the first of two
`projects` lists would be lost.

## Names

A name is that of one folder or file, never a path. It holds no `/`, nor `\` on
Windows, and no control character, has no space at either end and at most 255
bytes, and is not `.agents`, where harnesses look for skills, or `.git`, where
git keeps a repository's history. That of a project starts with no dot, since
the tools pass over such folders.

The names at the root differ from each other, and so do those in a project,
also where a file system would take two for one: `Docs` and `docs`, or two ways
to write the same accent.

The first move from or to a project, the inbox or the drafts at the root makes
the trash of that place, also where nothing is discarded: calls take turns there.

The tools know a folder by its present name alone. When you give the drafts, the
inbox or the trash another name here, rename the folders that are there along
with it, or nothing finds what lies in them any more.

## Who may see what

| Audience     | Who may see it                                                                          |
| ------------ | --------------------------------------------------------------------------------------- |
| `public`     | everyone; it may be published                                                           |
| `shared`     | the person, their agents, and those who work on the project, such as a team or a client |
| `private`    | the person and their agents, with the services that these work with                     |
| `restricted` | the person and the callers they name; it is sent to no further service                  |

A project's own mark holds, else that of its area. The drafts at the root and
the inbox have marks of their own. What has none is `private`.

## What a project holds

| Key        | Holds                                                                                                   |
| ---------- | ------------------------------------------------------------------------------------------------------- |
| `kept`     | the folders whose files stay; a file is promoted into one of them                                       |
| `required` | which of the kept folders each project has to have, and the guide's name where each has to have a guide |
| `other`    | further names that a project may hold, which no tool touches                                            |

A list that an area or a project gives replaces the whole list that would hold
there. One that it leaves out stays. A project whose `form` is `"free"` keeps a
form of its own: no check reports what it lacks or holds. The same is true where
no `form` is given for a project, by itself, its area or the desk: nothing says
then what belongs there.

The tool `desk_layout_read` names what differs, with its method `check`: what a
project has to have and lacks, and what it holds beside these names, the drafts
folder, the trash and the guide. A kept folder that is not there is no finding
unless it is required, and neither is what git keeps in a project that you have
under git, such as `.git` and `.gitignore`.

## Where clones lie

A project can name [its repositories](records.md#repositories). Which clones of
them are on this machine, and where, the tools find out in the folders of
`clones`:

```json
"clones": ["~/Code", "~/.config"]
```

Each is absolute, or has `~/` in front as `root` can. It is a clone itself or holds
clones, up to six levels below it. Folders whose names start with a dot,
`node_modules` and links are passed over there, and nothing in a clone is looked
at but the settings of its repository, for the address of its remote.

They lie off the desk. A path that is on it, or that holds it, makes the file
invalid. Whether a folder is there is looked at only when clones are asked for, so
that a drive can be away. One that is not there then, or that leads to the desk by
a link, is passed over, and the answer names it.

### Links to them in each project

With `clone_links` each project has a folder with a link to each of its clones:

```json
"clone_links": { "folder": "github" }
```

`Projects/Acme/github/shop` then leads to the clone of `github.com/acme/shop`, and
whoever works in the project finds the code there. Where two repositories of a
project have one name, both links have the owner in front: `acme--shop` and
`beta--shop`. A second clone of a repository is linked by the name of its folder.

The links are derived from the [records](records.md#repositories) and from the clones
that are there, so make none by hand. An agent puts them in order after it has cloned a
repository, and with a change of the repositories in a record; a
[command](tools.md#keeping-the-links-in-order) that a timer can run does it for all else.
What is no link to a clone stays as it is: your files, your folders and links of yours
to other places.

The name is free for that folder alone. It stands in no `form`, since every project
can have it.

## What makes it invalid

| Kind              | The file                                                                                     |
| ----------------- | -------------------------------------------------------------------------------------------- |
| `not_text`        | is not UTF-8; a byte order mark in front of the text is passed over                          |
| `not_json`        | is not valid JSON                                                                            |
| `too_large`       | is larger than 256 KiB                                                                       |
| `unknown_version` | has another version than `1`                                                                 |
| `same_key`        | gives a key twice in one object                                                              |
| `unknown_key`     | has a key that the table of keys does not                                                    |
| `wrong_value`     | lacks a required key, or gives a key a value that it does not take                           |
| `bad_name`        | has a name that breaks the rules above                                                       |
| `same_name`       | has one name for two things at the root                                                      |
| `bad_form`        | names two things of a project alike, or requires what is neither a kept folder nor the guide |
| `root`            | has a root that is not absolute, or is no folder that is there                               |
| `area_folder`     | has an area that is a link, or no folder                                                     |
| `same_area`       | has two areas that are one folder                                                            |
| `project_folder`  | lists a project that is not there, is a link, or is no folder                                |
| `same_project`    | lists one folder as two projects                                                             |

An area that is not there yet is fine: it has no projects. A project of the list
has to be there. After it was renamed by hand, its entry has to be changed too:
under the new name the project would take its area's audience, which may be a
wider one. When you have cleared a project's folder away and its record is to
stay, keep the entry and give it `"folder": "none"`: without the entry the record
would take that audience.

A tool refuses every call with `layout_error` while the file is missing, cannot
be read or is invalid. `details.reason` says which: `missing`, `unreadable` or
`invalid`. For an invalid one `details.problems` gives each kind with the area it
is in. The refusal holds neither the name of a project nor any text of the file,
since the caller may be one that must not know it.

## Reading it from outside

A guard, a hook or a script can judge a path by the same file:

1. Put the home directory for a leading `~` in `root`, and take the real path of
   the root and of the path in question. What does not lie below the root is not
   on the desk.
2. The first folder below the root is the drafts folder, the inbox, the trash, one
   of the two for records or an area. Anything else is nothing the tools touch.
3. In an area, the next folder is the project. Its entry gives its audience,
   else the area does, else it is `private`. A file, a link and a folder whose
   name starts with a dot are no projects, and have the audience of the area. In
   the folder of the records of projects, `Projects/Acme.json` has the audience of
   the project `Projects/Acme`, whether that has a folder or not. The records of
   people are `restricted`.
4. Tell folders apart by device and number, as `stat` gives them, and not by
   name: on a volume that folds case, `Acme` and `ACME` are one project. An entry
   holds for its folder also where that turns up in another area.
5. Refuse where the tools do: when the file cannot be read or is invalid, and
   when its version is one the reader does not know.

The version is raised when an older reader would misread the file. A key that a
later release adds does not raise it: an older release refuses a file that uses
the key, so update every harness before you use it.
