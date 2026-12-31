import { requireClearSense } from "../records/changes"
import {
  asGiven,
  editedNames,
  requireNamesOnce,
  requireNamesTakenOut,
  requireNewNames,
  requireNotBoth,
  requireOnce,
  type NameChanges,
} from "../records/name-changes"
import { invalid, oldValueError } from "../records/refusals"
import type { GivenProject } from "./arguments"
import { takenOut, type HeldProject, type NamedProjects } from "./edit-projects"
import { handleIdentity } from "./handles"
import { projectKey } from "./new-record"
import type { PersonRecord } from "./record"
import { handlesOf, type Handle } from "./somebody"

/** The fields that a call may empty, each one that it has to name to replace. */
export const CLEARABLE_FIELDS = ["languages", "time_zone"] as const

type ClearableField = (typeof CLEARABLE_FIELDS)[number]

export type EditArgs = NameChanges & {
  person: string
  add_handles?: Record<string, string[]>
  remove_handles?: Record<string, string[]>
  languages?: string[]
  old_languages?: string[]
  time_zone?: string
  old_time_zone?: string
  add_notes?: string[]
  remove_notes?: string[]
  add_projects?: GivenProject[]
  remove_projects?: GivenProject[]
  self?: boolean
  clear?: readonly ClearableField[]
  another_person?: boolean
}

/** The handles that a service has in a record or a call. */
export function listOf(handles: Readonly<Record<string, readonly string[]>>, service: string): readonly string[] {
  return Object.hasOwn(handles, service) ? handles[service]! : []
}

/** The handles of a service that a handle takes out: the ones spelled so, else all that it means. */
export function meantHandles(held: readonly string[], service: string, given: string): readonly string[] {
  if (held.includes(given)) return [given]
  const key = handleIdentity(service, given)
  return held.filter((handle) => handleIdentity(service, handle) === key)
}

/** The handles of a service that a call does not take out. */
export function keptHandles(held: readonly string[], service: string, removed: readonly string[]): string[] {
  const taken = new Set(removed.flatMap((given) => meantHandles(held, service, given)))
  return held.filter((handle) => !taken.has(handle))
}

function requireHandlesOnce({ add_handles = {}, remove_handles = {} }: EditArgs): void {
  for (const [service, added] of Object.entries(add_handles)) {
    requireOnce(added, (handle) => handleIdentity(service, handle), "added")
    requireNotBoth(added, listOf(remove_handles, service))
  }
  for (const removed of Object.values(remove_handles)) requireOnce(removed, asGiven, "taken out")
}

/**
 * A project can stand in both lists, which is how its roles or its note change,
 * but not with what it has both ways.
 */
function requireProjectsOnce({ added, removed }: NamedProjects): void {
  requireOnce(
    added.map(({ project }) => project),
    asGiven,
    "added",
  )
  const keys = removed.map(({ given, project }) => projectKey({ ...given, project }))
  const twice = removed.find((_, at) => keys.indexOf(keys[at]!) !== at)
  if (twice !== undefined) throw invalid(`"${twice.project}" is taken out twice.`)
  const same = added.find((entry) => keys.includes(projectKey(entry)))
  if (same === undefined) return
  throw invalid(
    `"${same.project}" is both added and taken out with what the record says of it. Leave it out of both lists.`,
  )
}

/** Refuses a call that does not make sense by itself. */
export function requireSense(args: EditArgs, projects: NamedProjects): void {
  requireClearSense(args, CLEARABLE_FIELDS)
  requireNamesOnce(args)
  requireHandlesOnce(args)
  const { add_notes = [], remove_notes = [] } = args
  requireOnce(add_notes, asGiven, "added")
  requireOnce(remove_notes, asGiven, "taken out")
  requireNotBoth(add_notes, remove_notes)
  requireProjectsOnce(projects)
}

function requireOldFields(args: EditArgs, record: PersonRecord): void {
  const held = {
    languages: record.languages.length > 0 ? record.languages : undefined,
    time_zone: record.timeZone,
  }
  const same = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other)
  for (const field of CLEARABLE_FIELDS) {
    const there = held[field]
    const given = args[field]
    const named = args[`old_${field}`]
    const replaces =
      there !== undefined && (args.clear?.includes(field) || (given !== undefined && !same(given, there))) === true
    if (named === undefined ? !replaces : same(named, there)) continue
    const message =
      named === undefined
        ? `The call replaces ${field}. Name in old_${field} what is there.`
        : `old_${field} is not what the record has in ${field}. Look the person up and name what is there.`
    throw oldValueError(message, field, typeof there === "string" ? there : there ? [...there] : null)
  }
}

/** A project that the record has is taken out only by a call that names its roles and its note as they are. */
function requireOldProjects({ removed }: NamedProjects): void {
  const other = removed.find((removal) => removal.entries.length > 0 && takenOut(removal).length === 0)
  if (other === undefined) return
  const message = `The record says something else of "${other.project}" than remove_projects does. Name the roles and the note that it has there.`
  const old = other.entries.map(({ project, roles, note }) => ({
    project,
    roles: [...roles],
    ...(note !== undefined && { note }),
  }))
  throw oldValueError(message, "projects", old)
}

/**
 * Refuses a call that replaces or clears something without naming it as it is,
 * and one that names what is not there.
 */
export function requireOldValues(args: EditArgs, record: PersonRecord, projects: NamedProjects): void {
  requireOldFields(args, record)
  requireOldProjects(projects)
}

/** Refuses a call that takes out what the record does not have. */
export function requireTakenOut(args: EditArgs, record: PersonRecord, { removed }: NamedProjects): void {
  requireNamesTakenOut(args, record.names)
  const unheld = handlesOf(args.remove_handles).find(
    ({ service, handle }) => meantHandles(listOf(record.handles, service), service, handle).length === 0,
  )
  if (unheld !== undefined) {
    throw invalid(
      `The record has no handle "${unheld.handle}" for ${unheld.service} to take out. Give one in remove_handles as the record has it.`,
    )
  }
  const note = args.remove_notes?.find((given) => !record.notes.includes(given))
  if (note !== undefined) {
    throw invalid(`The record has no note "${note}" to take out. Give one in remove_notes word for word.`)
  }
  const project = removed.find(({ entries }) => entries.length === 0)
  if (project !== undefined) {
    throw invalid(
      `The record has no project "${project.given.project}" to take out. Give one in remove_projects as desk_person_read gives it.`,
    )
  }
}

/** The refusal says nothing of how the record spells the handle, which the call may not have given. */
function requireNewHandle({ service, handle }: Handle, args: EditArgs, record: PersonRecord): void {
  const kept = keptHandles(listOf(record.handles, service), service, listOf(args.remove_handles ?? {}, service))
  const key = handleIdentity(service, handle)
  if (!kept.some((there) => handleIdentity(service, there) === key)) return
  throw invalid(
    `"${handle}" is there already for ${service}. Take that handle out in the same call to spell it another way.`,
  )
}

/** Refuses a call that adds what the record has and keeps. */
export function requireNewValues(
  args: EditArgs,
  record: PersonRecord,
  held: readonly HeldProject[],
  { added, removed }: NamedProjects,
): void {
  requireNewNames(args, record.names)
  for (const given of handlesOf(args.add_handles)) requireNewHandle(given, args, record)
  // A note cannot stand in both lists, so one that the record has stays.
  const note = args.add_notes?.find((given) => record.notes.includes(given))
  if (note !== undefined) throw invalid(`"${note}" is there already.`)
  const gone = new Set(removed.flatMap(takenOut).map(({ at }) => at))
  const there = added.find(({ project }) => held.some((entry) => entry.project === project && !gone.has(entry.at)))
  if (there !== undefined) {
    throw invalid(
      `"${there.project}" is there already. Take it out in the same call, with its roles and note, to change them.`,
    )
  }
}

export function requireSomeName(args: EditArgs, record: PersonRecord): void {
  if (editedNames(record.names, args).length > 0) return
  throw invalid("A record needs a name. Give another one in the same call.")
}
