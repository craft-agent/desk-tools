import { z } from "zod"
import type { AreaProjects, Desk } from "../layout/desk"
import { nameKey } from "../layout/names"
import { projectsNamed } from "../projects/find"
import { isPartlyClosed, type KnownProject, type KnownProjects } from "../projects/known"
import type { PersonProject } from "./record"

export const shownProjectSchema = z.object({
  project: z.string().describe("The project's path from the desk's root."),
  roles: z.array(z.string()).optional().describe("What the person does there."),
  note: z.string().optional(),
  gone: z.literal(true).optional().describe("No project is at this path, which the record gives."),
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
type Known = Pick<KnownProjects, "areas" | "projects">

/** Whether a match by another spelling of its folder stands for a hidden folder that the name can mean too. */
function meansHidden(area: AreaProjects | undefined, name: string, match: KnownProject): boolean {
  const key = nameKey(name)
  if (match.name === name || nameKey(match.name) !== key) return false
  return [...(area?.hidden ?? [])].some((hidden) => nameKey(hidden) === key)
}

/**
 * Where a recorded path leads for this caller, `undefined` where it is left
 * out. That nothing is there is said only where nothing in its area is closed,
 * and never of an area that cannot be listed.
 */
function resolved(
  known: Known,
  closed: ReadonlySet<AreaProjects>,
  path: string,
): Pick<ShownProject, "project" | "gone"> | undefined {
  const [areaName, name] = path.split("/") as [string, string]
  const area = known.areas.find((entry) => nameKey(entry.area.name) === nameKey(areaName))
  const matches = projectsNamed(known.projects, path)
  if (matches.length === 1 && !meansHidden(area, name, matches[0]!)) return { project: matches[0]!.path }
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
