import { lstat, readdir, stat } from "node:fs/promises"
import { join } from "node:path"
import { throwIfAborted } from "../abort"
import { ToolError, isAbortError } from "../errors"
import type { ToolContext } from "../tool"
import type { Audience } from "./audience"
import type { ProjectForm } from "./check"
import { folderAt, folderId, isGone, type LayoutArea } from "./folders"
import type { Layout } from "./load"
import { compareNames, isDotName, nameKey } from "./names"
import { requireLayout } from "./refusal"
import { readSight, type Sight } from "./sight"

/** The most paths the refusal of an unknown name lists, so that a large desk does not fill the answer. */
const MAX_LISTED_PROJECTS = 100

export type Project = {
  /** As the volume gives it. */
  name: string
  area: string
  /** From the desk's root, such as `Projects/Acme`. */
  path: string
  /** Absolute. */
  dir: string
  /** The folder's `folderId`. */
  id: string
  audience: Audience
  form: ProjectForm
}

/** The projects of one area that the caller may see. */
export type AreaProjects = {
  area: LayoutArea
  projects: readonly Project[]
  /** Something of the area was left out. */
  leftOut: boolean
  /**
   * The area is there, the caller sees it as a whole and it cannot be listed.
   * Of a closed one this would say more than that something was left out.
   */
  unreadable: boolean
}

export type Desk = { layout: Layout; sight: Sight }

/** What every tool starts with: the layout, and what this caller may see of it. */
export async function openDesk(ctx: Pick<ToolContext, "options" | "signal">, initCommand: string): Promise<Desk> {
  const layout = await requireLayout(ctx, initCommand)
  const sight = await readSight(ctx.options, layout)
  throwIfAborted(ctx.signal)
  return { layout, sight }
}

/** The marks of every area, by `folderId`: a mark belongs to a folder, not to the place it is listed in. */
type Marks = LayoutArea["marks"]

/** The project that a name in an area is, or `undefined` when it is no folder or is gone. */
async function readProject(area: LayoutArea, marks: Marks, name: string): Promise<Project | undefined> {
  const dir = join(area.path, name)
  let stats
  try {
    stats = await lstat(dir, { bigint: true })
  } catch (error) {
    if (isGone(error)) return undefined
    throw error
  }
  if (!stats.isDirectory()) return undefined
  const id = folderId(stats)
  const { audience, form } = marks.get(id) ?? area
  return { name, area: area.name, path: `${area.name}/${name}`, dir, id, audience, form }
}

/** Every project of an area, those the caller may not see among them; none when the area is gone. */
async function readProjects(area: LayoutArea, marks: Marks, signal: AbortSignal | undefined): Promise<Project[]> {
  let names: string[]
  try {
    names = await readdir(area.path)
  } catch (error) {
    if (isGone(error)) return []
    throw error
  }
  const projects: Project[] = []
  for (const name of names) {
    throwIfAborted(signal)
    if (isDotName(name)) continue
    const project = await readProject(area, marks, name)
    if (project !== undefined) projects.push(project)
  }
  return projects.sort((a, b) => compareNames(a.name, b.name))
}

/** The failure of a call whose desk is no longer what it looked at. */
export function deskChanged(): ToolError {
  return new ToolError("stale", "The desk changed while it was read. Call again.")
}

/**
 * Fails when a folder that the layout marked is not among the area's projects
 * under the name its entry gives, and when one has appeared at the name of an
 * entry that had none: what stands there would take the area's audience without
 * a word.
 */
async function checkMarksMet(area: LayoutArea, projects: readonly Project[]): Promise<void> {
  const met = [...area.marks].every(([marked, { name }]) =>
    projects.some((project) => project.id === marked && nameKey(project.name) === nameKey(name)),
  )
  if (!met) throw deskChanged()
  for (const { name } of area.withoutFolder.values()) {
    if ((await folderAt(join(area.path, name))) !== undefined) throw deskChanged()
  }
}

async function areaProjects(
  sight: Sight,
  area: LayoutArea,
  marks: Marks,
  signal: AbortSignal | undefined,
): Promise<AreaProjects> {
  const closed = !sight.area(area)
  const none: AreaProjects = { area, projects: [], leftOut: closed, unreadable: false }
  if (!area.there) return none
  let all: Project[]
  try {
    all = await readProjects(area, marks, signal)
  } catch (error) {
    if (isAbortError(error)) throw error
    return { ...none, unreadable: !closed }
  }
  await checkMarksMet(area, all)
  const projects = all.filter(({ id, audience }) => sight.project(area, id, audience))
  return { area, projects, leftOut: closed || projects.length < all.length, unreadable: false }
}

/** The projects the caller may see, by area in the layout's order. */
export async function listProjects(desk: Desk, signal?: AbortSignal): Promise<AreaProjects[]> {
  const marks: Marks = new Map(desk.layout.areas.flatMap((area) => [...area.marks]))
  const areas: AreaProjects[] = []
  for (const area of desk.layout.areas) {
    throwIfAborted(signal)
    areas.push(await areaProjects(desk.sight, area, marks, signal))
  }
  return areas
}

/** The id of the folder a path leads to, a link followed, or `undefined` where it leads to none. */
async function folderReached(path: string): Promise<string | undefined> {
  try {
    const stats = await stat(path, { bigint: true })
    return stats.isDirectory() ? folderId(stats) : undefined
  } catch {
    return undefined
  }
}

async function findDeskFolderIds({ layout }: Desk, signal?: AbortSignal): Promise<ReadonlySet<string> | undefined> {
  const { root, folders, areas } = layout
  const atRoot = [folders.inbox, folders.drafts, ...(folders.records === undefined ? [] : [folders.records])]
  const places = [root, ...atRoot.map((name) => join(root, name))]
  const ids = new Set<string>()
  for (const area of areas) {
    throwIfAborted(signal)
    places.push(area.path)
    let projects: Project[]
    try {
      projects = await readProjects(area, new Map(), signal)
    } catch (error) {
      if (isAbortError(error)) throw error
      return undefined
    }
    for (const { id, dir } of projects) {
      ids.add(id)
      places.push(join(dir, folders.drafts))
    }
  }
  for (const place of places) {
    const id = await folderReached(place)
    if (id !== undefined) ids.add(id)
  }
  return ids
}

const deskIds = new WeakMap<Desk, ReturnType<typeof findDeskFolderIds>>()

/**
 * The ids of the folders that make up the desk: the root, the areas, every
 * project, also one hidden from the caller, the inbox, the drafts folders and
 * that of the records.
 * It gives ids and nothing else, so that nothing of a hidden project can be
 * told from it. `undefined` when an area cannot be listed, since the projects
 * in it are then unknown. They are worked out once for an open desk.
 */
export function deskFolderIds(desk: Desk, signal?: AbortSignal): ReturnType<typeof findDeskFolderIds> {
  const ids = deskIds.get(desk) ?? findDeskFolderIds(desk, signal)
  deskIds.set(desk, ids)
  return ids
}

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

/** The places beside the areas that can be closed to a caller, in the order they are named in. */
const ROOT_PLACES = ["inbox", "drafts"] as const

export type RootPlace = (typeof ROOT_PLACES)[number]

/**
 * Where something was left out, by name alone: the areas, then the inbox, then
 * the drafts at the root. `places` are those of the two the answer is about.
 */
export function leftOut(
  desk: Desk,
  areas: readonly AreaProjects[],
  places: readonly RootPlace[] = ROOT_PLACES,
): string[] {
  const closed = ROOT_PLACES.filter((place) => places.includes(place) && !desk.sight[place])
  return [
    ...areas.filter((entry) => entry.leftOut).map(({ area }) => area.name),
    ...closed.map((place) => desk.layout.folders[place]),
  ]
}
