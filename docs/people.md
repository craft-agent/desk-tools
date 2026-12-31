# Records of people

A record says who somebody is: the names and handles that a person goes by, the
languages to write to them in, and what else it takes to answer them well. An
agent that meets a name or a handle in a message looks it up there. The
[conventions](conventions.md#records) give the reasons for what follows.

## Turning them on

1. Name a folder for them in the [layout](layout.md), with a name of your own
   choice: `"people": { "folder": ".people" }`.
2. Run the command [`init`](layout.md#making-one) once more. It makes the folder
   for your account alone and changes nothing else.
3. Add `people` to the setting [`toolsets`](settings.md) of each harness that is
   to have them. It is off by default, and apart from `projects`.
4. Tell an agent there whom you deal with, or write the files yourself.

Turning the toolset off takes the tools away and not the files. An agent with a
shell or file tools of its own can still read them, and keeping it from that is
for a rule of your harness, which has to name this folder.

## Where a record lies

In the folder that the layout names, one file for each person:
`.people/jane-doe.json`. The file can have any name that a file may have before
`.json`. It is what tells two people of one name apart, and a call can give it in
place of a name.

Entries whose names start with a dot are passed over, so you can keep the records
under git. A link is not followed.

## An example

```json
{
  "version": 1,
  "names": ["Jane Doe", "Jane", "JD"],
  "handles": {
    "github": ["janedoe"],
    "telegram": ["@jane_d"],
    "email": ["jane@acme.example"],
    "phone": ["+1 555 0100"]
  },
  "languages": ["en", "ja"],
  "time_zone": "America/New_York",
  "notes": ["Prefers a short message with the question first."],
  "projects": [{ "project": "Projects/Acme", "roles": ["design"], "note": "Decides on everything that customers see." }]
}
```

## The keys

| Key                  | Type                    | Meaning                                                                     |
| -------------------- | ----------------------- | --------------------------------------------------------------------------- |
| `$schema`            | text                    | for your editor; no tool reads it                                           |
| `version`            | number, required        | the version of the format, `1`                                              |
| `names`              | list of names, required | what the person is called, at most 20; first the one to use in a text       |
| `self`               | `true`                  | the record is your own                                                      |
| `handles`            | object                  | for each service, by its name, the handles there, at most 10 for each of 30 |
| `languages`          | list of language tags   | the languages to write in, the preferred one first, such as `ja` or `pt-BR` |
| `time_zone`          | name of a time zone     | such as `Asia/Tokyo`                                                        |
| `notes`              | list of texts           | what helps to answer the person, at most 50, each of at most 500 characters |
| `projects`           | list                    | the projects that the person works on, at most 50                           |
| `projects[].project` | path, required          | the project by its path, such as `Projects/Acme`                            |
| `projects[].roles`   | list of names           | what the person does there, in short words, at most 10                      |
| `projects[].note`    | text                    | what else there is to say of it; at most 500 characters                     |

A name has at most 100 characters and a handle at most 200. The name of a service
has lowercase letters, digits and single hyphens. No text here is empty, has a
line break or another control character, or has a space at either end.

Any other key stays as you wrote it. No tool reads anything into it, and the tool
that shows a record names it, so that a misspelt one is seen.

Write what helps to answer the person, such as who they are to you or the tone they
like, and nothing that you would not want an agent to know. A note is handed over as
it stands: name no project in it that is closed to some of your agents, and keep no
password there. Name nobody else in it either, who would still stand there once their
own record has gone.

## Finding a person

The answer says of everybody it gives how the query matched. These match as a
whole:

| `matched_by` | The query is                                                                                                      |
| ------------ | ----------------------------------------------------------------------------------------------------------------- |
| `handle`     | a handle of the person, with or without the `@` in front and the address of the service                           |
| `name`       | one of the names, without regard to case, to the width of a letter and to how many spaces stand between two words |
| `file`       | the name of the file                                                                                              |

Everybody who matches in one of these ways is given, and beside them the `others`:
names of further people in which the query stands as a part. A call that says
which service the handle is from gets those alone who have it there.

Only where nobody matches as a whole come the hints:

| `matched_by`       | The query is                                                              |
| ------------------ | ------------------------------------------------------------------------- |
| `handle_elsewhere` | a handle of the person on another service than the one that the call says |
| `part_of_a_name`   | a word or more of a name, or the beginning of one                         |

A part of a handle finds nobody. These addresses are taken off a handle:

| Service                       | Addresses                         |
| ----------------------------- | --------------------------------- |
| `github`                      | `github.com/`                     |
| `gitlab`                      | `gitlab.com/`                     |
| `x`                           | `x.com/`, `twitter.com/`          |
| `telegram`                    | `t.me/`, `telegram.me/`           |
| `instagram`                   | `instagram.com/`                  |
| `linkedin`                    | `linkedin.com/in/`                |
| `bluesky`                     | `bsky.app/profile/`               |
| `email`                       | `mailto:`                         |
| `phone`, `whatsapp`, `signal` | `tel:`, `wa.me/`, `signal.me/#p/` |

The handle of any other service is compared as it stands, without regard to case
and without an `@` in front.

The last three go by telephone numbers. A number is compared by its digits and
found on all three, whichever of them it is recorded for. Write it with the
country's in front: `555 0100` and `+1 555 0100` are two numbers here. One in a
`wa.me/` address always has the country's, and so has the id of a chat on
WhatsApp, `15550100@s.whatsapp.net`: both count as `+15550100`.

## Changing one and letting it go

An agent with the tools records a person and changes what is recorded. It names in
the call what it replaces, and leaves every key that it does not know as it is. A
name or a handle that somebody else has is refused, unless you say that the two are
two people. You can edit a file by hand at any time. An agent whose call is under
way then does not overwrite it.

The version before a change, and a record that is let go, lie in a trash in the
folder of these records. The tools for people bring them back, and the tools for
the trash do not know of them. You empty it with
[the command](tools.md#emptying-the-trash) for all the others, which says how many
records there are and of nobody whose they are.

Where somebody has asked you to forget them, let the record go and run that command
for it alone:

```sh
npx -y -p @craftsamo/desk-tools@<version> desk-tools-cli trash empty --person jane-doe --clearance restricted
```

It deletes the versions of this record and nothing else. An agent that lets the
record go gives you the command, and tells you which other records have a handle of
the person or name them in a note. Once that is taken out there, the version before
the change still has it, and goes by the same command with the name of that record.

When a project is over, when you clear it away or give its folder another name, the
records of the people who worked on it stay as they are. Whoever looks one of them up
is told that the project is over or gone. Put the old name among the names of
[the project's record](records.md#names), and it is found again.

What a project that is closed to an agent has to do with a person is told to that
agent by nothing. A change that it makes leaves that entry where it is.

## When a record is broken

The person is not found by what the record says until you have put it right. The
answer names the file and what is wrong there, with the kinds that
[the record of a project](records.md#when-a-record-is-broken) has.

## Reading them from outside

A script of yours can read the files as they are, by the rules of the
[records of projects](records.md#reading-them-from-outside). The version is raised
when an older reader would misread the file. A key that a later release adds does
not raise it.
