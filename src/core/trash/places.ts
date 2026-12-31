import { join } from "node:path"
import type { Audience } from "../layout/audience"
import { listProjects, type AreaProjects, type Desk, type Project } from "../layout/desk"
import { folderAt } from "../layout/folders"
import type { TrashPlace } from "../moves/box"
import { findProject } from "../projects/find"
import { isPartlyClosed, knownProjects, recordPlace, type KnownProjects } from "../projects/known"

/**
 * A place with a trash of its own: a project, the inbox, the folder of the
 * records, or the root for the drafts that lie there. What a record says of
 * where an item lay is relative to it.
 */
export type TrashHome = {
  /** From the desk's root, empty for the root itself. */
  path: string
  /** Absolute. */
  at: string
  /** The `folderId` of a project, by which the caller was let in; no other home has one. */
  id?: string
  audience: Audience
  trash: TrashPlace
  /** Whose an entry is, by the `from` of its record; a home without it tells of every entry. */
  tells?: (from: string) => Told
  /** What `tells` cannot place is not named to this caller, who is told of the trash in its stead. */
  veiled?: boolean
  /** The one project whose entries are told. */
  only?: string
  /** The home of the records of people, whose names a run of the command tells nobody. */
  people?: true
}

/**
 * Whose an entry is: the path of its project, the area of one that the caller
 * may not know of, or `"unclear"` where `from` is no record's place.
 */
type Told = { project: string } | { closed: string } | "unclear"

/** One project's trash, or those of no project alone; neither is every one the caller sees. */
export type TrashScope = { project?: string; noProject?: boolean }

function homeAt({ layout }: Desk, path: string, at: string, audience: Audience): TrashHome {
  const { trash } = layout.folders
  const place = { path: path === "" ? trash : `${path}/${trash}`, at: join(at, trash) }
  return { path, at, audience, trash: { ...place, closed: audience === "restricted" } }
}

export function projectHome(desk: Desk, { path, dir, id, audience }: Project): TrashHome {
  return { ...homeAt(desk, path, dir, audience), id }
}

/** Whether a project's folder still is the one that the caller was let into: another one can have taken its place. */
export async function isStillHome({ at, id }: TrashHome): Promise<boolean> {
  return id === undefined || (await folderAt(at)) === id
}

export function inboxHome(desk: Desk): TrashHome {
  const { root, folders, audiences } = desk.layout
  return homeAt(desk, folders.inbox, join(root, folders.inbox), audiences.inbox)
}

/** The root's own trash takes the drafts that lie there and nothing else, so their audience is its own. */
export function rootHome(desk: Desk): TrashHome {
  const { root, audiences } = desk.layout
  return homeAt(desk, "", root, audiences.drafts)
}

function toldBy(desk: Desk, known: KnownProjects, from: string): Told {
  const place = recordPlace(desk, from.split("/"))
  if (place === undefined) return "unclear"
  const owner = known.projectOf(place.area, place.name)
  return owner ? { project: owner.path } : { closed: place.area.name }
}

/**
 * The folder of the records as a home, where the layout names one. Its trash is
 * its owner's alone, and tells of an entry what the caller may know of the
 * project it is of.
 */
export async function recordsHome(desk: Desk, signal?: AbortSignal, only?: string): Promise<TrashHome | undefined> {
  const { root, folders } = desk.layout
  if (folders.records === undefined) return undefined
  const known = await knownProjects(desk, signal)
  return {
    ...homeAt(desk, folders.records, join(root, folders.records), "restricted"),
    tells: (from) => toldBy(desk, known, from),
    veiled: known.areas.some((entry) => entry.unlisted || isPartlyClosed(desk, entry)),
    ...(only !== undefined && { only }),
  }
}

/**
 * The folder of the records of people as a home, where the layout names one.
 * Its trash is its owner's alone, and no tool of the trash is given it.
 */
export function peopleHome(desk: Desk): TrashHome | undefined {
  const { root, folders } = desk.layout
  if (folders.people === undefined) return undefined
  return { ...homeAt(desk, folders.people, join(root, folders.people), "restricted"), people: true }
}

/** Whether a home tells the caller which project an entry with this `from` is of. */
export function tellsProject({ tells }: TrashHome, from: string): boolean {
  const told = tells?.(from)
  return typeof told === "object" && "project" in told
}

/**
 * The homes a call is about, as far as the caller may see them: the root, the
 * inbox, the records, then the projects by area. `areas` are those that were
 * listed for it.
 */
export async function trashHomes(
  desk: Desk,
  { project, noProject }: TrashScope,
  signal?: AbortSignal,
): Promise<{ homes: TrashHome[]; areas: AreaProjects[] }> {
  if (project !== undefined) {
    const found = await findProject(desk, project, signal)
    const records = await recordsHome(desk, signal, found.path)
    return { homes: [...(records ? [records] : []), projectHome(desk, found)], areas: [] }
  }
  const own = [...(desk.sight.drafts ? [rootHome(desk)] : []), ...(desk.sight.inbox ? [inboxHome(desk)] : [])]
  if (noProject) return { homes: own, areas: [] }
  const areas = await listProjects(desk, signal)
  const records = await recordsHome(desk, signal)
  const projects = areas.flatMap(({ projects }) => projects.map((found) => projectHome(desk, found)))
  return { homes: [...own, ...(records ? [records] : []), ...projects], areas }
}
