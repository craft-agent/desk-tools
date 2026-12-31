import type { Desk } from "../layout/desk"
import { isPlainName, MAX_NAME_BYTES } from "../layout/names"
import { RECORD_INDENT, sameSet } from "../records/changes"
import { isPassedOver, recordFileName, spokenKey } from "../records/names"
import { RECORD_VERSION, valueProblems } from "../records/read"
import { invalid, unholdableError } from "../records/refusals"
import type { GivenProject } from "./arguments"
import { handleIdentity } from "./handles"
import { givenPersonSchema, type PersonRecord } from "./record"
import { handlesOf } from "./somebody"

/** What a call gives for a new record. */
export type PersonFields = {
  names: string[]
  handles?: Record<string, string[]>
  languages?: string[]
  time_zone?: string
  notes?: string[]
  projects?: GivenProject[]
  self?: true
}

export function requirePersonName(desk: Desk, person: string): void {
  const file = recordFileName(person)
  // A name that is passed over among the records would give one that nobody reads.
  const isRead = !isPassedOver(desk, person) && !isPassedOver(desk, file)
  if (isPlainName(person) && isRead && Buffer.byteLength(file) <= MAX_NAME_BYTES) return
  throw invalid(
    `"${person}" is no name for a record: give the name of one file without .json, with no "/" and no control character, no space at either end and no dot in front, that is not the name of the trash and takes at most ${MAX_NAME_BYTES} bytes with its .json.`,
  )
}

/** Refuses what a record cannot hold, naming each argument as a broken record names its keys. */
export function requireFields({ names, handles, languages, time_zone, notes, projects, self }: PersonFields): void {
  const given = { version: RECORD_VERSION, names, handles, languages, time_zone, notes, projects, self }
  const problems = valueProblems(given, givenPersonSchema)
  if (problems.length > 0) throw unholdableError(problems)
}

/** The record's file as it is written, its keys in the order of the format's page. */
export function personText(fields: PersonFields, projects: readonly GivenProject[] | undefined): string {
  const { names, handles, languages, time_zone, notes, self } = fields
  const record = {
    version: RECORD_VERSION,
    names,
    self,
    handles,
    languages,
    time_zone,
    notes,
    projects: projects?.map(({ project, roles, note }) => ({ project, roles, note })),
  }
  return `${JSON.stringify(record, null, RECORD_INDENT)}\n`
}

function handleKeys(handles: PersonRecord["handles"] | undefined): string[] {
  return handlesOf(handles).map(({ service, handle }) => JSON.stringify([service, handleIdentity(service, handle)]))
}

/** What an entry of a record says of a project, as far as one is compared with another. */
type SaidProject = { project: string; roles?: readonly string[]; note?: string }

/** What two entries of a record say of one project, without regard to the order of the roles. */
export function projectKey({ project, roles = [], note }: SaidProject): string {
  return JSON.stringify([project, [...new Set(roles)].sort(), note ?? null])
}

/**
 * Whether a record says already what each field that is given says. `projects`
 * are those of the call by their paths, `held` those of the record that the
 * caller is told of, by where each leads.
 */
export function saysAll(
  { names, handles, languages, time_zone, notes, self }: PersonFields,
  projects: readonly GivenProject[] | undefined,
  record: PersonRecord,
  held: readonly SaidProject[],
): boolean {
  return (
    sameSet(names.map(spokenKey), record.names.map(spokenKey)) &&
    (handles === undefined || sameSet(handleKeys(handles), handleKeys(record.handles))) &&
    (languages === undefined || JSON.stringify(languages) === JSON.stringify(record.languages)) &&
    (time_zone === undefined || time_zone === record.timeZone) &&
    (notes === undefined || sameSet(notes, record.notes)) &&
    (projects === undefined || sameSet(projects.map(projectKey), held.map(projectKey))) &&
    (self === undefined || record.self)
  )
}
