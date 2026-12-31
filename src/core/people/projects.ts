import { z } from "zod"
import type { AreaProjects, Desk } from "../layout/desk"
import { nameKey } from "../layout/names"
import { projectsNamed } from "../projects/find"
import { isPartlyClosed, recordOf, type KnownProject, type KnownProjects } from "../projects/known"
import type { PersonProject } from "./record"

export const shownProjectSchema = z.object({
  project: z.string().describe("The project's path from the desk's root."),
  roles: z.array(z.string()).optional().describe("What the person does there."),
  note: z.string().optional(),
  gone: z.literal(true).optional().describe("No project is at this path, which the record gives."),
  name: z.string().optional().describe("What the project is called in a text, where its record says so."),
  ended: z.literal(true).optional().describe("The project is over: its record says so."),
})

type ShownProject = z.infer<typeof shownProjectSchema>

/**
 * The areas in which something is closed to the caller, in the layout's order.
 * The marks of the layout count beside what was left out, since a project that
 * has no record, or one in an area that cannot be listed, is left out of no
 * list.
 */
export function closedAreas(desk: Desk, areas: readonly AreaProjects[]): ReadonlySet<AreaProjects> {
  const isClosed = (entry: AreaProjects) =>
    isPartlyClosed(desk, entry) ||
    [...entry.area.marks].some(([id, { audience }]) => !desk.sight.project(entry.area, id, audience))
  return new Set(areas.filter(isClosed))
}

/** What is known of the projects, as far as a path is looked up in it. */
type Known = Pick<KnownProjects, "areas" | "projects" | "isWithheld">

/**
 * Whether a recorded name means something that is closed to the caller, so that
 * it stands for no other project, such as one whose record gives that name. A
 * visible folder that is spelled so is the one that is meant.
 */
function meansClosed(known: Known, { area, projects, hidden }: AreaProjects, name: string): boolean {
  const key = nameKey(name)
  const folders = projects.filter((project) => nameKey(project.name) === key)
  if (folders.some((project) => project.name === name)) return false
  // A mark that a visible folder carries itself closes nothing, also where this caller's settings alone open it.
  const isOwnMark =
    folders.some((project) => area.marks.has(project.id)) &&
    !area.withoutFolder.has(key) &&
    ![...hidden].some((other) => nameKey(other) === key)
  return !isOwnMark && known.isWithheld(area, name)
}

/** A project that the caller may see, with what its record says that an answer about a person repeats. */
function toldProject(project: KnownProject): Pick<ShownProject, "project" | "name" | "ended"> {
  const record = recordOf(project)
  const [name] = record?.names ?? []
  return {
    project: project.path,
    ...(name !== undefined && { name }),
    ...(record?.status === "ended" && { ended: true }),
  }
}

/**
 * Where a recorded path leads for this caller, `undefined` where it is left
 * out. That nothing is there is said only where nothing in its area is closed,
 * and never of an area that cannot be listed.
 */
export function resolved(
  known: Known,
  closed: ReadonlySet<AreaProjects>,
  path: string,
): Pick<ShownProject, "project" | "gone" | "name" | "ended"> | undefined {
  const [areaName, name] = path.split("/") as [string, string]
  const area = known.areas.find((entry) => nameKey(entry.area.name) === nameKey(areaName))
  const matches = projectsNamed(known.projects, path)
  const isClosed = area !== undefined && closed.has(area) && meansClosed(known, area, name)
  if (matches.length === 1 && !isClosed) return toldProject(matches[0]!)
  if (area === undefined ? closed.size > 0 : closed.has(area)) return undefined
  return matches.length === 0 && !area?.unlisted ? { project: path, gone: true } : { project: path }
}

/** A project of a record as a caller is told of it, with the keys of its entry that no tool knows. */
export type ToldProject = { shown: ShownProject; otherKeys: readonly string[] }

/** The projects of a record as this caller may be told of them; how many are left out is told nowhere. */
export function personProjects(
  known: Known,
  closed: ReadonlySet<AreaProjects>,
  recorded: readonly PersonProject[],
): ToldProject[] {
  return recorded.flatMap(({ project, roles, note, otherKeys }) => {
    const found = resolved(known, closed, project)
    if (found === undefined) return []
    const shown = { ...found, ...(roles.length > 0 && { roles: [...roles] }), ...(note !== undefined && { note }) }
    return { shown, otherKeys }
  })
}
