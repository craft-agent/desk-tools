---
name: desk-guides
description: 'Use when a guide of the person''s desk is to be written, shortened or corrected: the AGENTS.md at the desk''s root, in an area or in a project, which tells agents what to do there ("write an AGENTS.md for this project", "this guide is too long", "the guide is out of date", "turn this into instructions", "the check found something in a guide", AGENTS.md を書いて, AGENTS.md を整理して, AGENTS.md が長すぎる, 指示として書き直して, プロジェクトの決まりを残して). Covers which lines a guide needs, how one is worded, which of the guides it belongs in, what goes elsewhere, and how the person agrees before anything is written. Not for the AGENTS.md of a repository, for skills or the instructions of one agent, for a project''s documents, or for the layout.'
metadata:
  toolset: work
---

# Writing a guide

A guide is the file of instructions at the desk's root, in an area or in a
project, `AGENTS.md` unless the layout names another. It is a prompt: text that
is put into an agent's context so that the agent does the right thing in that
place. It is no document about the place.

It reaches an agent in the middle of a job, beside other text, and it costs room
there each time. The agent may have started somewhere else, and may never see
the folder.

## Which lines it needs

Ask of every line: **what would an agent do wrong without it?** Where the answer
is "nothing", the line goes.

| Goes                                        | Because                                                                        |
| ------------------------------------------- | ------------------------------------------------------------------------------ |
| what the project is, its history, its goals | it asks for nothing; the one fact that matters goes into an instruction        |
| a list of the folders and what they hold    | an instruction names the file that it is about; the rest an agent finds        |
| a principle, such as "quality comes first"  | nobody can tell whether it was kept; write the rule that stands behind it      |
| what a guide above it says                  | the agent gets both, and one of the two goes stale                             |
| what a tool or a skill explains             | it is there when it is needed                                                  |
| what is only looked up now and then         | it goes into a kept folder such as `docs/`, and the guide says when to read it |

A place about which there is nothing to say needs no guide. Where the layout asks
for one all the same, ask the person what it should hold, or whether it is still
to be asked for.

## How a line is worded

- **It says what to do, and when**: "Before you send an offer, …", "When a
  customer writes, …". It must not start anything by itself, since it arrives in
  the middle of another job.
- **It names the thing**: the file, the field, the command, the form of a date.
  Give the path of a file from the guide's own folder: the agent may have started
  somewhere else.
- **It says what to do instead** where it forbids something. An agent that knows
  only what is wrong has to guess what is right.
- **It gives the reason in half a sentence** where an agent could think that the
  case at hand is different.
- **One instruction for each line**, the one with the most costly mistake first.
  No capitals and no "important": where everything is, nothing is.
- **Lines for one kind of work stand together** under one such as "When you write
  show notes:".

| Before                                           | After                                                                                          |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| "`docs/` holds specs and design."                | nothing                                                                                        |
| "The prices were agreed with the customer."      | "Before you change a price, read `docs/pricing.md`: the customer has agreed to these numbers." |
| "Do not use the old logo."                       | "Use `assets/logo-2026.svg`. The licence of the older ones has ended."                         |
| "Be careful with customer data."                 | "In issues and reports, name a customer by their number, never by name."                       |
| "Reports are written every month. They are PDF." | "Hand over a report as PDF, one for each month, named `2026-05.pdf`."                          |

## Which guide it belongs in

- What holds for the whole desk stands in the root's guide alone, what holds for
  an area in the area's, and a project's says what differs there. An agent gets
  all of them, the root's first, so say nothing twice.
- What stands in the guides of several projects belongs above them, once, where
  everybody who gets the guide above may know it. Else it stays where it is.
- The guide of the root and that of an area reach every agent that works below.
  Never name a `restricted` project in them, nor in the guide of a project that is
  not `restricted` itself.
- What concerns the code of a repository belongs in the repository.
- What only one agent has to know belongs in the instructions of that agent.

## Steps

1. **Look at what is there.** `desk_layout_read`
   `{"method":"check","project":"Acme"}` names what it finds in a project's
   guide, and `fixes` what puts it right. Leave out `project` for the guide of an
   area or the root, and to see what the guides of several projects have in
   common. A finding is a hint, and whether the text reads as instructions the
   check cannot tell. Then read the guide, unless it is `refused`, those above it
   (the area's and the root's, each in the folder above) and the files that it
   names: what they say turns a vague line into an exact question.
2. **Find out what agents get wrong here.** Ask the person what they have to say
   again and again, and what has gone wrong. Ask what stands behind a principle
   or a warning that you cannot turn into an instruction. Never make one up: a
   rule that you invented is followed like one of theirs.
3. **Go through the old text line by line** and decide for each: it stays, it is
   reworded, it goes to a kept folder, it goes up to the guide above, or it goes.
   Keep the language of the old text.
4. **Try the new text** where you can start another agent that may see the
   project: give it the text and a small job there, to be done in a draft, and
   nothing else. The tool that opens the draft hands it the old guide too, so say
   that the new text holds. What it had to guess is missing from the text.
5. **Show the person the old text beside the new one**, with what becomes of
   every old line and why, and wait for their yes. They may know why a line is
   there. Say what would be gone for good, because it stands nowhere else, and
   offer a file in a kept folder for it.
6. **Write it with your own tools**; no tool of the desk writes a guide. Then
   check it again.

Where the guide is a link, or the check names another one that is the same file
(`same_as`), it is the guide of other places too. Tell the person which, take out
only what holds for none of them, and change the file that the link leads to, by
the rules of the place where that lies.

## A whole one

Before:

```markdown
# Acme

Website and shop of Acme, a maker of garden tools. Customer since 2024.

## Layout

- `docs/`: specs, design, notes of meetings
- `data/`: price lists and orders
- `assets/`: logos and photos

## Principles

- Quality first. Everything is consistent.
- Be careful with prices and with customer data.
- Do not use the old logo.
```

After, with what the person said when asked:

```markdown
# Acme

- Before you change a price, read `docs/pricing.md`: the customer has agreed to
  these numbers.
- Round an amount only in the last step, to full cents. Their bookkeeping
  compares the sums.
- In issues and reports, name a customer by their number, never by name.
- Use `assets/logo-2026.svg`. The licence of the older ones has ended.
```
