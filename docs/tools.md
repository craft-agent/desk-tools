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

## Trash (`trash`)

On by default. Lets go of what is not to be kept, shows what was, and brings it back.

| Tool                 | What it does                                                                                                                                                                                                                                 | Class          |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| `desk_trash_add`     | move drafts, things in them, inbox items and entries that the layout does not know in a project into the trash of where they lie, up to 50 in one call, asking the person every time; it takes no kept file and no guide, and frees no space | administrative |
| `desk_trash_read`    | list what lies in the trashes with where it lay, its size, when and why it came in and the days since, filtered, sorted and in pages, with the totals (`list`)                                                                               | read           |
| `desk_trash_restore` | bring items back from a trash to where they lay, as their records say, up to 50 in one call, asking the person every time; a taken name is refused, or the file there goes into the trash first                                              | administrative |

## Grants (`grants`)

Off by default. Delegates bounded writes for jobs where no person can answer;
see [Writes no one is there to approve](permissions.md#writes-no-one-is-there-to-approve).

| Tool                | What it does                                             | Class          |
| ------------------- | -------------------------------------------------------- | -------------- |
| `desk_grant_create` | ask a person to delegate one tool's writes within limits | administrative |
| `desk_grant_read`   | list grants and their use, or read the usage log         | read           |
| `desk_grant_revoke` | remove a grant so no more calls run under it             | overwrite      |
