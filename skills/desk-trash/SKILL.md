---
name: desk-trash
description: 'Use when something on the person''s desk is to be let go: a draft that is done with, an item of the inbox nobody needs, a stray folder in a project, or when it matters what lies in the trash ("throw this draft away", "clean up the drafts", "delete this file from the inbox", "what is in the trash?", 下書きを捨てて, 下書きを片付けて, 受信箱のファイルを消して, 要らないものを捨てて, ゴミ箱に何があるか). Covers what may be let go and who decides it, and what a refusal means. Not for deciding what a finished draft leaves behind, for repositories and their worktrees, for files that are kept, or for anything outside the desk.'
metadata:
  toolset: trash
---

# Letting go

Nothing is deleted here. What is let go lies in the trash of the place that it
came from, until a person empties it.

| Tool              | Does                                                                          | Writes |
| ----------------- | ----------------------------------------------------------------------------- | ------ |
| `desk_trash_add`  | moves drafts, what lies in them, inbox items and stray entries into the trash | yes    |
| `desk_trash_read` | lists what lies in the trash, where it lay and since when                     | no     |

## Letting something go

- **The person says what goes.** Show them what each item is, how big it is and
  since when nobody has changed it, and propose what can go with your reason.
  What they say nothing about stays. That something is old is no reason by
  itself.
- **Look into a draft before you propose it.** What was handed over from it is
  often there twice, and what was never handed over is only there. Name what
  would be gone from sight.
- **One call for all of them**:
  `desk_trash_add {"paths":["drafts/20260401-site-launch","inbox/mail/scan.pdf"]}`.
  The person is asked once and sees every item. Where the list is refused as
  `too_many`, make one call for each place.
- **It takes** a draft or something in one, an item of the inbox, and an entry
  that the layout does not know in a project's folder, which the check of the
  desk names. It takes nothing that is kept, no guide and nothing inside a
  repository. For those the person has their own tools.
- **When the person declines, the items stay.** Ask what they want to do
  instead, and do not take another way, such as `rm` or `mv`: a file moved into
  a trash by hand has no record, and nobody can bring it back.

`discarded` gives the `entry` of each item, its own folder in the trash. `errors`
names the ones that stayed where they were and why: tell the person of both.

## When a call is refused

`details.refused` lists every item that cannot go, where there is more than one.
Nothing has moved then.

- `linked_worktree`: git ties the folder to its place, as `details.git_ties` says.
  Tell the person which it is. A worktree goes with `git worktree remove`, once
  they agree.
- `unreadable`, `not_writable`: the system does not let the tools at it. Relay it,
  and change no rights yourself.
- `other_volume`, `too_large`: a person moves it with their own tools.
- `overlap`: one item lies in another, or is named twice. Give one of them.
- `out_of_reach`: no tool takes this one. The message says what it takes.
- `stale`: something changed after the person was asked. Look again, and tell them
  what is different before the next call.

## What is in the trash

`desk_trash_read {"method":"list"}` gives what was let go last first, with
`"project":"Acme"` in one project's trash alone.

- `from` says where it lay, and `reason` whether it was let go (`discarded`) or
  gave way to another file (`replaced`).
- `leftover` marks a name that a move gave up. Its file is where that move took
  it, so nothing is lost and nothing is to be done.
- `unread` names what the list could not make out, such as a folder that
  somebody put there by hand. Tell the person.

Letting go frees no room on the disk, and nothing leaves the trash because of its
age. Only the person empties it. Never delete anything there yourself.
