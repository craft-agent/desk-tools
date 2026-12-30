import { posix } from "node:path"
import { ToolError } from "../errors"
import { brokenRecordError } from "../projects/refusals"
import { calledSo, recordName, spokenKey } from "../records/names"
import type { People } from "./folder"

/** The most broken records that a refusal names. */
const MAX_NAMED_BROKEN = 50

/** A record that a name can mean, with what is wrong where it cannot be read. */
type Meant = { person: string; broken?: People["broken"][number] }

function recordFiles({ people, broken }: People): Meant[] {
  return [
    ...people.map(({ person }) => ({ person })),
    ...broken.map((record) => ({ person: recordName(posix.basename(record.file))!, broken: record })),
  ]
}

function namedSo({ people }: People, given: string): Meant[] {
  const key = spokenKey(given)
  return people.filter(({ record }) => record.names.some((name) => spokenKey(name) === key))
}

/**
 * The record that a call means which says whose record it is, a broken one
 * among them: the one whose file is called so, else the only one that has it as
 * a whole name. A part of a name and a handle find nobody.
 */
export function meantRecord(recorded: People, given: string): Meant {
  const called = calledSo(recordFiles(recorded), given)
  const meant = called.length > 0 ? called : namedSo(recorded, given)
  if (meant.length > 1) {
    const people = meant.map(({ person }) => person)
    const message = `"${given}" is the name of several people: ${people.join(", ")}. Give one of these in person.`
    throw new ToolError("invalid_argument", message, { details: { reason: "ambiguous", people } })
  }
  const [only] = meant
  if (only === undefined) {
    const files = recorded.broken.slice(0, MAX_NAMED_BROKEN).map(({ file }) => file)
    const message = `Nobody is recorded as "${given}". Look the person up with desk_person_read.`
    throw new ToolError("not_found", message, {
      details: { reason: "unknown_person", ...(files.length > 0 && { broken_records: files }) },
    })
  }
  return only
}

/** The record that a call which changes one means, refused where that is broken. */
export function meantPerson(recorded: People, given: string): string {
  const { person, broken } = meantRecord(recorded, given)
  if (broken) throw brokenRecordError(person, broken.file, broken.problems)
  return person
}
