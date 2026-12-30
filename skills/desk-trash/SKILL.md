---
name: desk-trash
description: 'Use when something on the person''s desk is to be let go or brought back: a draft that is done with, an item of the inbox nobody needs, a stray folder in a project, or a file that another one replaced ("throw this draft away", "clean up the drafts", "delete this file from the inbox", "what is in the trash?", "bring back what I deleted", "the disk is full", 下書きを捨てて, 下書きを片付けて, 受信箱のファイルを消して, 要らないものを捨てて, ゴミ箱に何があるか, 捨てたものを戻して, 元に戻して, ゴミ箱を空にして, 容量を空けて). Covers what may be let go and who decides it, what a refusal means, how something comes back, and what frees space. Not for deciding what a finished draft leaves behind, for repositories and their worktrees, for letting go of files that are kept, or for anything outside the desk.'
metadata:
  toolset: trash
---

# Letting go and bringing back

Nothing is deleted here. What is let go lies in the trash of the place that it
came from, until a person empties it, and comes back to where it lay.

| Tool                 | Does                                                                          | Writes |
| -------------------- | ----------------------------------------------------------------------------- | ------ |
| `desk_trash_add`     | moves drafts, what lies in them, inbox items and stray entries into the trash | yes    |
| `desk_trash_read`    | lists what lies in the trash, where it lay and since when                     | no     |
| `desk_trash_restore` | brings items back to where they lay                                           | yes    |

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
- **It takes** a draft or something in one, an item of the inbox, an entry that the
  layout does not know in a project's folder, which the check of the desk names,
  and the record of a project, whose folder stays. It takes nothing that is kept,
  no guide and nothing inside a repository. For those the person has their own
  tools.
- **When the person declines, the items stay.** Ask what they want to do
  instead, and do not take another way, such as `rm` or `mv`: a file moved into
  a trash by hand has no record, and nobody can bring it back.

`discarded` gives the `entry` of each item, by which it comes back. `errors`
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
- `overlap`: one item lies in another, is named twice, or is one file with
  another. Give one of them.
- `out_of_reach`: no tool takes this one. The message says what it takes.
- `stale`: something changed after the person was asked. Look again, and tell them
  what is different before the next call.

## What is in the trash

`desk_trash_read {"method":"list"}` gives what was let go last first, with
`"project":"Acme"` in one project's trash alone, the versions of its record
included.

- `from` says where it lay, and `reason` whether it was let go (`discarded`) or
  gave way to another file (`replaced`). The record of a project is replaced with
  every change.
- `leftover` marks a name that a move gave up. Its file has another one, as a
  rule where that move took it, so there is nothing to bring back.
- `unread` names what the list could not make out, such as a folder that
  somebody put there by hand. Tell the person.

## Bringing something back

- **Give `entry` as the list has it, and its `from` as `to`**:
  `desk_trash_restore {"items":[{"entry":"Projects/Acme/.trash/20260512T101112-a1b2c3","to":"Projects/Acme/drafts/20260401-site-launch"}]}`.
  It comes back there and nowhere else. A folder on the way that is gone is made
  again. Several items go in one call, and the person is asked once.
- **`taken`: something lies there by now.** Where that is a file, compare the
  two: the one that was let go lies in its entry, as a rule under `item`. Ask the
  person which one they want, unless they have said so. With `"replace":true` the
  one that lies there goes into the trash, and `replaced` in the result is its
  entry, so this can be undone the same way. A folder that lies there has to go
  first, if the person says so.
- **`instruction_files`: it holds files that harnesses take for instructions**,
  such as an `AGENTS.md`. Tell the person which, and add
  `"instruction_files":true` once they agree.
- **`not_restorable`**: the message says why. A person can take what lies there
  out by hand.

## Room on the disk

Letting go frees nothing, and nothing leaves the trash because of its age. Only
the person empties it, in a terminal of their own, with the command that
`to_free_space` gives in the list and after a discard. It goes through the whole
desk, not through this discard alone, shows what goes and asks. With
`--project <name>` it keeps to one project, and with `--check` it only shows.
Before they do, tell them how much lies there, which `totals` of the list says,
and name what they could still want of it, such as an older version of a file.
Neither run the command nor answer its question for them: it deletes for good.
