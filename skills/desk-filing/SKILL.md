---
name: desk-filing
description: 'Use when something that a job has made is to stay: a file or a folder goes from a draft into the project it belongs to and gets its name there ("keep this", "file the final version", "put the result into the project", "this one is approved, save it", "replace the old price list with this one", これを残して, 成果物をプロジェクトに入れて, 完成版を保存して, 正式版にして, 下書きからプロジェクトに移して, 古い版と差し替えて, 案件のフォルダに保管して). Covers who decides what is kept and under which name, finding the place, replacing an older version, a project that more people see, and what becomes of the rest of the draft. Not for letting go of what is left over, for files that belong into a repository, for sending or publishing a file, or for opening a draft.'
metadata:
  toolset: filing
---

# Keeping what a job has made

What lies in a draft is on its way. A file is kept once it lies in one of a
project's kept folders, and it gets there because the person says so.

| Tool                 | Does                                                             | Writes |
| -------------------- | ---------------------------------------------------------------- | ------ |
| `desk_draft_promote` | moves files and folders out of drafts into a project, to be kept | yes    |

## Before you move anything

- **The person decides what is kept, where and under which name.** That a job is
  done is no request to keep its files. Where they have not said it, propose:
  each file with the place and the name it would get, and why. What they say
  nothing about stays in the draft.
- **Propose the result, not the way to it.** Notes, tries and older versions
  stay behind. Look into the draft first (`desk_draft_read`; one that belongs to
  no project is listed with `"no_project":true`), so that you leave out nothing
  the result needs, such as the pictures of a page.
- **Find the place.** `desk_layout_read {"method":"view","project":"Acme"}` gives
  the folders whose files stay in `form`, under `kept`, there or in the area's.
  Look at what lies in them already and at the project's guide, and follow how
  things are sorted and named there. Where two folders would do, ask.
- **Choose a name for somebody who does not know the job.** It says what the file
  is. `final`, `v3` or the day the job started say nothing there, unless the
  files beside it are named that way.
- **See whether the name is taken.** Where a file has it, compare the two, and
  tell the person what the old one holds that the new one does not. They say
  which one is to stay.
- **See who will see it.** The project's audience can be wider than that of the
  place where the draft lies, which for the drafts at the root is in
  `desk_layout_read {"method":"view"}`. Two projects that are both `shared` have
  different people. Then read the file for what the others are not to see, its
  comments and hidden parts included, and tell the person what you found and who
  would see it.
- **Put the file right where it lies**, before the call: hold it against the
  project's guide, and change what the person agrees to. What you take out and
  nobody has elsewhere goes into another file of the draft.
- **Ask all of it at once**: the place, the name, what gives way, who will see
  it, and what has to be put right.

## The call

`from` is the path in the draft, and `to` the whole path that the item gets, its
name included:

`desk_draft_promote {"items":[{"from":"Projects/Acme/drafts/20260401-site-launch/prices-new.csv","to":"Projects/Acme/docs/prices.csv","replace":true}]}`

- **One call for everything that goes into one project**, also from several
  drafts. The person is asked once and sees every item. For another project make
  another call, and make none to try something out.
- **`"replace":true`** where a file of that name gives way. It goes into the
  trash and can be brought back.
- **`"wider_audience":"shared"`**, or whichever the project has, where more or
  other people will see the item than now and the person knows it.
- **The files move.** They are gone from the draft, so keep a file only when
  nothing there still works with it.
- **Many files that belong together** go as one folder: put them into one in the
  draft first. A folder is never merged into one that is there. Give its files
  one by one then.
- **The draft itself is no item.** You choose what of it is kept.

## When a call is refused

Nothing has moved then. `details.refused` lists every item that cannot go, where
there is more than one.

- `taken`, `wider_audience`: something of the above was not seen before. See to it
  now, and ask the person where they have not said it. Do not get around a taken
  name with one such as `prices-2.csv`: two versions side by side leave the next
  reader guessing.
- `instruction_files`: it holds files that harnesses take for instructions, such
  as an `AGENTS.md`, and every agent that works there would follow them. Tell the
  person which, and add `"instruction_files":true` once they agree.
- `out_of_reach`: the message says which of the two paths it is about. `from`
  names something in a draft, never the draft itself, and nothing in a
  repository. `to` lies below one of the folders that `details.kept` names. What
  belongs into a repository gets there with git.
- `several_destinations`: make one call for each project.
- `overlap`: one item lies in another, is named twice, or two go to one place.
- `linked_worktree`, `unreadable`, `not_writable`, `other_volume`, `too_large`:
  relay what the message says, and do not work around it.
- `stale`: something changed after the person was asked. Look again, and tell
  them what is different before the next call.

**When the person declines, everything stays where it is.** Ask what they want
instead, and do not take another way, such as `mv` or `cp`.

## Afterwards

- **Tell the person what lies where**, by the `path` of each item, and what did
  not move and why (`errors`).
- **`replaced`** is the entry in the trash of the file that gave way. Name it: by
  it the old version comes back.
- **`links_cut`** names links that may lead nowhere now, as a rule because they
  pointed to something in the draft. Look where they lead, and offer to put right
  what is broken.
- **`left_in_drafts`** says how much is still in each draft, and with
  `incomplete` that it could not see all of it. Where the job is over, look at
  what is there, say what of it lies nowhere else, and propose what can go. Do
  not let go of it unasked.
- **From now on the kept file is the source.** Take facts from it and point to it,
  never to a draft.
