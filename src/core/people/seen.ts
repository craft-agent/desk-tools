import type { AreaProjects } from "../layout/desk"
import type { KnownProjects } from "../projects/known"
import type { Json } from "../records/changes"
import { unholdableError } from "../records/refusals"
import { personProjects, resolved } from "./projects"
import { judgePerson, type PersonRecord } from "./record"
import { showPerson, type ShownPerson } from "./shown"

/** What tells whether this caller may be told of a project that a record names. */
export type Reached = { known: KnownProjects; closed: ReadonlySet<AreaProjects> }

/** A record's value without the projects that are closed to the caller, which are told by nothing. */
export function seenValue(value: Json, { known, closed }: Reached): Json {
  const projects = value.projects as Json[] | undefined
  if (projects === undefined) return value
  const seen = projects.filter((entry) => resolved(known, closed, entry.project as string) !== undefined)
  return { ...value, projects: seen }
}

/** The record that a text stands for, refused where it would be no record. */
export function judgedPerson(text: string): PersonRecord {
  const reading = judgePerson(text)
  if (reading.state === "broken") throw unholdableError(reading.problems)
  return reading.record
}

/**
 * The person as the answer of a write gives them: as a lookup does, without how
 * they were found and without a handle.
 */
export function toldPerson(person: string, record: PersonRecord, { known, closed }: Reached): ShownPerson {
  const projects = personProjects(known, closed, record.projects)
  return showPerson({ person, record }, { contacts: new Set(), noted: true, projects })
}
