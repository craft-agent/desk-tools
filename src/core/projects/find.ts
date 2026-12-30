import { ToolError } from "../errors"
import type { AreaProjects, Desk, Project } from "../layout/desk"
import { nameKey } from "../layout/names"
import { spokenKey } from "../records/names"
import { brokenRecords, deskAreas, knownProjects, recordOf, type KnownProject, type KnownProjects } from "./known"
import { organizationsOf } from "./organizations"
import { unreadNote } from "./unread"

/** The most paths the refusal of an unknown name lists, so that a large desk does not fill the answer. */
const MAX_LISTED_PROJECTS = 100

/**
 * The projects that a name means by the name they have on the desk, with or
 * without the area in front, compared as a volume compares names. Folders of
 * one area that a volume keeps apart are told from each other by their
 * spelling.
 */
function namedOnDesk<T extends Pick<Project, "area" | "name">>(projects: readonly T[], name: string): T[] {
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

const recordedKeys = new WeakMap<KnownProject, ReadonlySet<string>>()

/** What the names that a project's record gives are compared by; none for a broken record. */
function keysOfRecord(project: KnownProject): ReadonlySet<string> {
  let keys = recordedKeys.get(project)
  if (keys === undefined) {
    const names = recordOf(project)?.names ?? []
    keys = new Set(names.map(spokenKey).filter((key) => key !== ""))
    recordedKeys.set(project, keys)
  }
  return keys
}

/** The projects whose records give a name, with or without the area in front. */
function namedInRecords(known: readonly KnownProject[], name: string): KnownProject[] {
  const whole = spokenKey(name)
  const slash = name.indexOf("/")
  const inArea = slash < 0 ? undefined : nameKey(name.slice(0, slash))
  const below = spokenKey(name.slice(slash + 1))
  return known.filter((project) => {
    const keys = keysOfRecord(project)
    return keys.has(whole) || (nameKey(project.area) === inArea && keys.has(below))
  })
}

/**
 * The projects that a name means: by the name of the folder, or of the record
 * where there is no folder, and by the names that records give. A path that
 * means something on the desk means that alone.
 */
export function projectsNamed(known: readonly KnownProject[], name: string): KnownProject[] {
  const onDesk = namedOnDesk(known, name)
  if (onDesk.length > 0 && name.includes("/")) return onDesk
  const matches = new Set([...onDesk, ...namedInRecords(known, name)])
  return known.filter((project) => matches.has(project))
}

const foldersOf = (areas: readonly AreaProjects[]) => areas.flatMap(({ projects }) => projects)

/**
 * The refusal of a name that none of the projects a caller can mean has, which
 * are `seen`; it says where one may lie unseen.
 */
function unknownProject(
  name: string,
  { areas, projects, unread }: KnownProjects,
  seen: readonly Pick<Project, "path">[],
  organization?: string,
): ToolError {
  const unlisted = areas.filter(({ unreadable }) => unreadable).map(({ area }) => area.name)
  const note = unreadNote([...brokenRecords(projects), ...unread], "name")
  let message = `There is no project "${name}" that this caller may see.`
  if (unlisted.length > 0) {
    message += ` Nothing is known of the projects in ${unlisted.join(", ")}, which cannot be listed.`
  }
  message += note.message
  if (organization !== undefined) message += " It is the name of an organization: list its projects with organization."
  return new ToolError("not_found", message, {
    details: {
      reason: "unknown_project",
      projects: seen.slice(0, MAX_LISTED_PROJECTS).map(({ path }) => path),
      projects_total: seen.length,
      ...(unlisted.length > 0 && { unreadable: unlisted }),
      ...note.details,
      ...(organization !== undefined && { organization }),
    },
  })
}

/** The refusal of a name that only projects without a folder have, so that no file can go there. */
function withoutFolder(name: string, matches: readonly KnownProject[]): ToolError {
  const paths = matches.map(({ path }) => path)
  return new ToolError(
    "not_found",
    `No project called "${name}" has a folder on the desk. Recorded without one: ${paths.join(", ")}.`,
    { details: { reason: "without_folder", projects: paths } },
  )
}

/** The one of the projects that a name means, refused where it means several. */
function onlyOne<T extends Pick<Project, "path">>(name: string, matches: readonly T[]): T {
  if (matches.length > 1) {
    const paths = matches.map(({ path }) => path)
    throw new ToolError(
      "invalid_argument",
      `"${name}" is the name of several projects: ${paths.join(", ")}. Give one of these paths.`,
      { details: { reason: "ambiguous", projects: paths } },
    )
  }
  return matches[0]!
}

/**
 * The one project with a folder that a name means among those the caller may
 * see. No other is looked through, so the answer for a hidden project is that
 * for a name that nobody has. A path of a folder is found without reading a
 * record.
 */
export async function findProject(desk: Desk, name: string, signal?: AbortSignal): Promise<Project> {
  if (name.includes("/")) {
    const atPath = namedOnDesk(foldersOf(await deskAreas(desk, signal)), name)
    if (atPath.length > 0) return onlyOne(name, atPath)
  }
  const known = await knownProjects(desk, signal)
  const matches = projectsNamed(known.projects, name)
  const folders = matches.flatMap(({ folder }) => folder ?? [])
  if (folders.length > 0) return onlyOne(name, folders)
  throw matches.length > 0 ? withoutFolder(name, matches) : unknownProject(name, known, foldersOf(known.areas))
}

/**
 * The one project that a name means among those the caller may see, with a
 * folder or without.
 */
export function findKnownProject(known: KnownProjects, name: string): KnownProject {
  const matches = projectsNamed(known.projects, name)
  if (matches.length > 0) return onlyOne(name, matches)
  throw unknownProject(name, known, known.projects, organizationsOf(known.projects).get(spokenKey(name)))
}
