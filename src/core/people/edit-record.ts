import { changeLines, valueLine, withKey, type Json } from "../records/changes"
import { editedNames } from "../records/name-changes"
import type { GivenProject } from "./arguments"
import { keptHandles, listOf, type EditArgs } from "./edit-checks"
import { takenOut, type NamedProjects } from "./edit-projects"

/** The fields that a call may change, in the order in which they are told. */
export const PERSON_FIELDS = ["names", "handles", "languages", "time_zone", "notes", "projects", "self"] as const

export type PersonField = (typeof PERSON_FIELDS)[number]

/** The keys of a record in the order of the format's page. */
const PAGE_ORDER = ["$schema", "version", "names", "self", "handles", "languages", "time_zone", "notes", "projects"]

const ENTRY_ORDER = ["project", "roles", "note"]

/** A key as the file has it, from one of a value that keeps its numbers. */
type NameOf = (key: string) => string

/** The new value of a field, `undefined` where the record keeps what it has. */
type Change = { value: unknown } | undefined

/** `value` is what the record gets where `after` differs: `undefined` takes the key out. */
function unlessSame(before: unknown, after: unknown, value: unknown): Change {
  return JSON.stringify(before) === JSON.stringify(after) ? undefined : { value }
}

const listChange = (before: readonly unknown[], after: readonly unknown[]): Change =>
  unlessSame(before, after, after.length > 0 ? after : undefined)

/** A service of which the call takes the last handle out goes with it. */
function handlesChange(held: Record<string, string[]>, args: EditArgs, nameOf: NameOf): Change {
  const { add_handles = {}, remove_handles = {} } = args
  const keys = new Map(Object.keys(held).map((key) => [nameOf(key), key]))
  let edited = held
  for (const service of new Set([...Object.keys(remove_handles), ...Object.keys(add_handles)])) {
    const key = keys.get(service) ?? service
    const list = listOf(held, key)
    const next = [...keptHandles(list, service, listOf(remove_handles, service)), ...listOf(add_handles, service)]
    if (JSON.stringify(next) === JSON.stringify(list)) continue
    const { [key]: _, ...others } = edited
    edited = next.length > 0 ? { ...edited, [key]: next } : others
  }
  if (edited === held) return undefined
  return { value: Object.keys(edited).length > 0 ? edited : undefined }
}

/** A project that is taken out and added again keeps its place and what else its entry says. */
function projectsChange(held: readonly Json[], { added, removed }: NamedProjects): Change {
  const taken = new Map(removed.flatMap((removal) => takenOut(removal).map(({ at }) => [at, removal.project])))
  const again = new Map<string, GivenProject>(added.map((entry) => [entry.project, entry]))
  const kept = held.flatMap((entry, at) => {
    const project = taken.get(at)
    if (project === undefined) return [entry]
    const given = again.get(project)
    if (given === undefined) return []
    again.delete(project)
    return [withKey(withKey(entry, "roles", given.roles, ENTRY_ORDER), "note", given.note, ENTRY_ORDER)]
  })
  const fresh = [...again.values()].map(({ project, roles, note }) => ({
    project,
    ...(roles !== undefined && { roles }),
    ...(note !== undefined && { note }),
  }))
  return listChange(held, [...kept, ...fresh])
}

function textChanges(record: Json, args: EditArgs): { languages: Change; time_zone: Change } {
  const { languages, time_zone, clear = [] } = args
  const spoken = (record.languages ?? []) as string[]
  const given = clear.includes("languages") ? [] : languages
  const zone = clear.includes("time_zone") ? undefined : (time_zone ?? record.time_zone)
  return {
    languages: given === undefined ? undefined : listChange(spoken, given),
    time_zone: unlessSame(record.time_zone, zone, zone),
  }
}

function editedValues(record: Json, args: EditArgs, projects: NamedProjects, nameOf: NameOf) {
  const names = (record.names ?? []) as string[]
  const notes = (record.notes ?? []) as string[]
  const { add_notes = [], remove_notes = [], self } = args
  const values: Record<PersonField, Change> = {
    names: listChange(names, editedNames(names, args)),
    handles: handlesChange((record.handles ?? {}) as Record<string, string[]>, args, nameOf),
    ...textChanges(record, args),
    notes: listChange(notes, [...notes.filter((note) => !remove_notes.includes(note)), ...add_notes]),
    projects: projectsChange((record.projects ?? []) as Json[], projects),
    self: self === undefined ? undefined : unlessSame(record.self === true, self, self || undefined),
  }
  return values
}

/** A record as a call changes it; every key that the call does not name stays as it is. */
export function editedPerson(
  record: Json,
  args: EditArgs,
  projects: NamedProjects,
  write: (value: unknown) => string,
): Json {
  const values = editedValues(record, args, projects, (key) => JSON.parse(write(key)) as string)
  let edited = record
  for (const field of PERSON_FIELDS) {
    const change = values[field]
    if (change !== undefined) edited = withKey(edited, field, change.value, PAGE_ORDER)
  }
  return edited
}

/**
 * What goes and what comes in each field that changes, one line each, a value
 * as `write` gives it. Names and languages stand as whole lists, since their
 * order counts.
 */
export function personLines(
  before: Json,
  after: Json,
  fields: readonly PersonField[],
  write: (value: unknown) => string,
): string {
  const line = (value: unknown) => valueLine(value, write)
  return changeLines(before, after, fields, (field, value) => {
    if (field === "handles") {
      const services = Object.entries(value as Record<string, string[]>)
      return services.flatMap(([key, list]) => list.map((handle) => `${JSON.parse(write(key))}: ${write(handle)}`))
    }
    return field === "notes" || field === "projects" ? (value as unknown[]).map(line) : [line(value)]
  })
}
