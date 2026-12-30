# Records of projects

A project on the desk needs no record: a folder in an area is enough. A record
adds what the folder cannot tell, above all the other names that people use for
the project, so that an agent that hears one of them finds the right folder. The
[conventions](conventions.md#records) give the reasons for what follows.

## Turning them on

1. Name a folder for them in the [layout](layout.md), with a name of your own
   choice: `"records": { "folder": ".records" }`.
2. Run the command [`init`](layout.md#making-one) once more. It makes the folder
   for your account alone and changes nothing else.
3. Write a file for a project that goes by more than one name.

From the next call on every tool takes the names that the records give. The tool
that lists the projects and shows their records is off by default: add
`projects` to the setting [`toolsets`](settings.md).

## Where a record lies

In the folder that the layout names, by the area and the name of its project:
`.records/Projects/Acme.json` is the record of `Projects/Acme`. After you have
renamed a project's folder by hand, rename its record too.

A record stays when the folder of its project has gone, and the project can still
be looked up. Where the layout has marked that project, keep the mark, as
[the layout's page](layout.md#what-makes-it-invalid) says: else the record gets
the audience of the area.

In an area where something is closed to a harness, that harness is shown a record
without a folder only when the layout has an entry for the project, such as
`{ "name": "OldShop", "folder": "none" }`. Without one the record could as well
be that of a closed project whose folder you have renamed.

Entries whose names start with a dot are passed over, so you can keep the records
under git. A link is not followed, neither as a record nor as one of the folders.

## An example

```json
{
  "version": 1,
  "names": ["Acme Garden Shop", "AGS"],
  "summary": "The website and the shop of Acme, a maker of garden tools.",
  "status": "active",
  "organization": "Acme Holdings",
  "links": [{ "title": "The shop", "url": "https://shop.acme.example/" }, { "url": "https://status.acme.example/" }]
}
```

## The keys

| Key             | Type                | Meaning                                                                     |
| --------------- | ------------------- | --------------------------------------------------------------------------- |
| `$schema`       | text                | for your editor; no tool reads it                                           |
| `version`       | number, required    | the version of the format, `1`                                              |
| `names`         | list of names       | what else the project is called, at most 20; first the one to use in a text |
| `summary`       | text                | what the project is, in a sentence or two; at most 500 characters           |
| `status`        | `active` or `ended` | whether it is going on; `active` unless given                               |
| `organization`  | name                | what it belongs to: a company, a client, a club                             |
| `links`         | list                | pages of the project, at most 50                                            |
| `links[].url`   | address, required   | an `http` or `https` address of at most 2000 characters                     |
| `links[].title` | name                | what is there                                                               |

A name has at most 100 characters. No text here is empty, has a line break or
another control character, or has a space at either end. The folder's own name
needs no entry in `names`.

Any other key stays as you wrote it. No tool reads anything into it, and the tool
that shows a record names it, so that a misspelt one is seen. Write nothing about
a person into a record, neither a name nor an address, and no password.

## Names

- A name counts as a whole, without regard to case, to the width of a letter and
  to how many spaces stand between two words: `ags` finds the project above, and
  `Garden Shop` does not.
- A name that several projects have is refused with the paths of all of them. The
  folder's name of one can be a name in the record of another.
- A path such as `Projects/Acme` always means the folder that it spells. The area
  can stand in front of any other name too: `Projects/AGS`.
- Where a project that the harness may not see has the name as well, nothing says
  so.

## Letting one go

An agent discards a record like a draft, by its path, and brings it back the same
way. The project's folder stays where it is. The records have a trash of their
own, in their folder. An entry there is told of only to a harness that may see
the project it is of. You empty that trash with [the command](tools.md#emptying-the-trash)
for all the others.

## When a record is broken

The project goes on under the name of its folder, and the names of its record
are not known until you have put the file right. The tool that shows the record
gives the place in the file and what is wrong there:

| Kind              | The file                                                            |
| ----------------- | ------------------------------------------------------------------- |
| `unreadable`      | cannot be opened, or is a link or a folder                          |
| `too_large`       | is larger than 64 KiB                                               |
| `not_text`        | is not UTF-8; a byte order mark in front of the text is passed over |
| `not_json`        | is not valid JSON                                                   |
| `same_key`        | gives a key twice in one object                                     |
| `unknown_version` | has another version than `1`                                        |
| `wrong_value`     | lacks a required key, or gives a key a value that it does not take  |

## Reading them from outside

A script of yours can read the files as they are:

1. Find the root and the folder of the records in the layout, and who may see
   each project, as [its page](layout.md#reading-it-from-outside) says.
2. In that folder, each folder is an area, and each file in it with a name that
   ends in `.json` is the record of the project that the rest of the name says.
   Pass over what starts with a dot, and what is a link.
3. Take a record only when it is valid, and treat a key that you do not know as
   one that is not there.

The version is raised when an older reader would misread the file. A key that a
later release adds does not raise it.

An agent with file tools of its own can read these files too. A rule of your
harness that keeps it out of a restricted area has to name the area's folder of
records as well, such as `.records/Home`.
