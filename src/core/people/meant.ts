import { posix } from "node:path"
import { ToolError } from "../errors"
import { nameKey } from "../layout/names"
import { brokenRecordError } from "../projects/refusals"
import { recordName, spokenKey } from "../records/names"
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

/** The records whose file is called so: the one spelled like it, else all that a volume takes it for. */
function calledSo(files: readonly Meant[], given: string): Meant[] {
  const spelled = files.filter(({ person }) => person === given)
  return spelled.length > 0 ? spelled : files.filter(({ person }) => nameKey(person) === nameKey(given))
}

function namedSo({ people }: People, given: string): Meant[] {
  const key = spokenKey(given)
  return people.filter(({ record }) => record.names.some((name) => spokenKey(name) === key))
}

/**
 * The record that a call which changes one means: the one whose file is called
 * so, else the only one that has it as a whole name. A part of a name and a
 * handle find nobody, since such a call says whose record it is.
 */
export function meantPerson(recorded: People, given: string): string {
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
  if (only.broken) throw brokenRecordError(only.person, only.broken.file, only.broken.problems)
  return only.person
}
