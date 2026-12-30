import { ToolError } from "../errors"
import { listProjects, type AreaProjects, type Desk, type Project } from "../layout/desk"
import { nameKey } from "../layout/names"

/** The most paths the refusal of an unknown name lists, so that a large desk does not fill the answer. */
const MAX_LISTED_PROJECTS = 100

/**
 * The projects that a name means, with or without its area in front, compared
 * as a volume compares names. Folders of one area that a volume keeps apart
 * are told from each other by their spelling.
 */
export function projectsNamed(projects: readonly Project[], name: string): Project[] {
  const parts = name.split("/")
  if (parts.length > 2 || parts.includes("")) return []
  const spelled = parts.at(-1)!
  const inArea = parts.length === 2 ? nameKey(parts[0]!) : undefined
  const matches = projects.filter(
    (project) =>
      (inArea === undefined || nameKey(project.area) === inArea) && nameKey(project.name) === nameKey(spelled),
  )
  if (matches.some((project) => project.area !== matches[0]!.area)) return matches
  const exact = matches.filter((project) => project.name === spelled)
  return exact.length === 1 ? exact : matches
}

/** The refusal of a name that no project the caller may see has; it says where one may lie unseen. */
function unknownProject(name: string, areas: readonly AreaProjects[]): ToolError {
  const seen = areas.flatMap(({ projects }) => projects)
  const unlisted = areas.filter(({ unreadable }) => unreadable).map(({ area }) => area.name)
  const unknown = `There is no project "${name}" that this caller may see.`
  const note = ` Nothing is known of the projects in ${unlisted.join(", ")}, which cannot be listed.`
  return new ToolError("not_found", unlisted.length > 0 ? `${unknown}${note}` : unknown, {
    details: {
      reason: "unknown_project",
      projects: seen.slice(0, MAX_LISTED_PROJECTS).map(({ path }) => path),
      projects_total: seen.length,
      ...(unlisted.length > 0 && { unreadable: unlisted }),
    },
  })
}

/**
 * The one project a name means among those the caller may see. No other is
 * looked through, so the answer for a hidden project is that for a name that
 * nobody has.
 */
export async function findProject(desk: Desk, name: string, signal?: AbortSignal): Promise<Project> {
  const areas = await listProjects(desk, signal)
  const matches = projectsNamed(
    areas.flatMap(({ projects }) => projects),
    name,
  )
  const [match] = matches
  if (match === undefined) throw unknownProject(name, areas)
  if (matches.length > 1) {
    const paths = matches.map(({ path }) => path)
    throw new ToolError(
      "invalid_argument",
      `"${name}" is the name of several projects: ${paths.join(", ")}. Give one of these paths.`,
      { details: { reason: "ambiguous", projects: paths } },
    )
  }
  return match
}
