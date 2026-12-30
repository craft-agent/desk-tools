import { ToolError } from "../errors"
import { deskChanged } from "../layout/desk"
import type { Item } from "../moves/move"
import { requireWritable } from "../projects/on-desk"
import { changedFields, RECORD_INDENT, type Json } from "../records/changes"
import { keptJson } from "../records/kept-json"
import { addedNames } from "../records/name-changes"
import { spokenKey } from "../records/names"
import { invalid, requireWithinLimit } from "../records/refusals"
import type { CallDescription, ToolContext } from "../tool"
import type { TrashHome } from "../trash/places"
import { trashTaker } from "../writes/checks"
import { identityOf, isReadable } from "../writes/prompt"
import {
  requireNewValues,
  requireOldValues,
  requireSense,
  requireSomeName,
  requireTakenOut,
  type EditArgs,
} from "./edit-checks"
import { heldProjects, namedProjects } from "./edit-projects"
import { describeEdit } from "./edit-prompt"
import { editedPerson, PERSON_FIELDS, personLines, type PersonField } from "./edit-record"
import { peopleToChange, type People, type Person } from "./folder"
import { onService } from "./match"
import { meantPerson } from "./meant"
import { leftOutOf, openPeople, reachedProjects, recordThere } from "./on-desk"
import { judgedPerson, seenValue, toldPerson } from "./seen"
import type { ShownPerson } from "./shown"
import { handlesOf, requireNoOtherSelf, somebodyElse, somebodyError, type Brought } from "./somebody"

/** A call that may run, with everything that it found and will do. */
export type EditPlan = {
  root: string
  /** As the record is to be. */
  person: ShownPerson
  changed: PersonField[]
  broken: People["broken"]
  leftOut: string[]
  home: TrashHome
  /** The record's file, from the desk's root. */
  file: string
  /** The record as it was found. */
  over: Item
  /** What is to be written. */
  text: string
  description: CallDescription
}

/** The names and handles that the call gives and that the record does not have, by any spelling. */
function brought(args: EditArgs, own: Person): Brought {
  const names = new Set(own.record.names.map(spokenKey))
  return {
    names: addedNames(args).filter((name) => !names.has(spokenKey(name))),
    handles: handlesOf(args.add_handles).filter(
      ({ service, handle }) => onService([own], handle, service).length === 0,
    ),
  }
}

/**
 * What a call finds and will do, refused where it cannot run. The gate, the
 * description and the run all come through here, so each refuses alike.
 */
export async function editPlan(args: EditArgs, ctx: ToolContext, initCommand: string): Promise<EditPlan> {
  const { desk, home } = await openPeople(ctx, initCommand)
  const reached = await reachedProjects(desk, ctx.signal)
  const recorded = await peopleToChange(desk, home.path, ctx.signal)
  const person = meantPerson(recorded, args.person)
  const held = await recordThere(home, person, ctx.signal)
  if (held === undefined) throw deskChanged()
  const { record } = held
  const entries = heldProjects(record, reached)
  const projects = namedProjects(args, entries, reached)

  requireSense(args, projects)
  requireOldValues(args, record, projects)
  requireTakenOut(args, record, projects)
  requireNewValues(args, record, entries, projects)
  requireSomeName(args, record)
  const kept = keptJson(held.text)
  const value = kept.value as Json
  const edited = editedPerson(value, args, projects, kept.write)
  const changed = changedFields(value, edited, PERSON_FIELDS)
  const text = `${kept.write(edited, RECORD_INDENT)}\n`
  // A text that is not written may be any size, such as a compact record that this form would make too large.
  if (changed.length > 0) requireWithinLimit(text)
  // Judged without what is closed first, so that a refusal counts no place of a closed project.
  const after = seenValue(edited, reached)
  judgedPerson(kept.write(after))
  const next = judgedPerson(text)
  if (changed.length === 0) throw invalid(`The record of "${person}" says that already.`, "no_change")

  const others = recorded.people.filter((other) => other.person !== person)
  const added = brought(args, { person, record })
  const somebody = somebodyElse(others, added)
  if (somebody.people.length > 0 && !args.another_person) throw somebodyError(somebody)
  if (args.self && !record.self) requireNoOtherSelf(others)

  await requireWritable([home.at, (await trashTaker(home)).at], person)
  const isNewToOthers = added.names.length > 0 || added.handles.length > 0
  const description = describeEdit({
    person,
    name: record.names[0]!,
    changed,
    changes: personLines(seenValue(value, reached), after, changed, kept.write),
    shared: somebody.people,
    broken: isNewToOthers ? recorded.broken.map(({ file }) => file) : [],
    found: [held.file, held.text, ...identityOf(held.found), text],
  })
  if (!isReadable(description, ctx.options)) {
    const message = `The changes to the record of "${person}" are longer than a person can read in the prompt. Change less in one call, or a person changes the record with their own tools.`
    throw new ToolError("invalid_argument", message, { details: { reason: "too_many" } })
  }
  return {
    root: desk.layout.root,
    person: toldPerson(person, next, reached),
    changed,
    broken: recorded.broken,
    leftOut: leftOutOf(reached),
    home,
    file: held.file,
    over: { at: held.at, found: held.found },
    text,
    description,
  }
}
