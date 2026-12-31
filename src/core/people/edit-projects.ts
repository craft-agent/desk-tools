import { findKnownProject } from "../projects/find"
import type { GivenProject } from "./arguments"
import { projectKey } from "./new-record"
import { resolved } from "./projects"
import type { PersonRecord } from "./record"
import type { Reached } from "./seen"

/** A project of a record as this caller is told of it; `at` is its place in the file. */
export type HeldProject = {
  at: number
  project: string
  gone?: true
  roles: readonly string[]
  note?: string
}

/** A project that a call takes out, with the entries of the record that are of it. */
export type RemovedProject = {
  /** As the call gives it. */
  given: GivenProject
  /** By which the entries of it are told of. */
  project: string
  entries: readonly HeldProject[]
}

/** The projects that a call names: those that it adds by their paths. */
export type NamedProjects = { added: GivenProject[]; removed: RemovedProject[] }

export function heldProjects({ projects }: PersonRecord, { known, closed }: Reached): HeldProject[] {
  return projects.flatMap(({ project, roles, note }, at) => {
    const found = resolved(known, closed, project)
    return found === undefined ? [] : [{ at, ...found, roles, ...(note !== undefined && { note }) }]
  })
}

/**
 * The entries of its project that a removal takes out: those that say what it
 * names, since that goes with them.
 */
export function takenOut({ given, project, entries }: RemovedProject): HeldProject[] {
  const named = projectKey({ ...given, project })
  return entries.filter((entry) => projectKey({ ...entry, project }) === named)
}

/**
 * One that the record tells of at the path that the call gives is meant by it,
 * also where nothing is there. Any other name is looked up as every tool looks
 * one up, so that a closed project gets the answer of one that nobody has.
 */
function removedProject(given: GivenProject, held: readonly HeldProject[], { known }: Reached): RemovedProject {
  const told = held.filter((entry) => entry.project === given.project)
  if (told.length > 0) return { given, project: given.project, entries: told }
  const { path } = findKnownProject(known, given.project)
  return { given, project: path, entries: held.filter((entry) => entry.project === path) }
}

export function namedProjects(
  { add_projects = [], remove_projects = [] }: { add_projects?: GivenProject[]; remove_projects?: GivenProject[] },
  held: readonly HeldProject[],
  reached: Reached,
): NamedProjects {
  return {
    added: add_projects.map((given) => ({ ...given, project: findKnownProject(reached.known, given.project).path })),
    removed: remove_projects.map((given) => removedProject(given, held, reached)),
  }
}
