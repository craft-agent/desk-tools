import { join } from "node:path"
import type { Audience } from "../layout/audience"
import { listProjects, type AreaProjects, type Desk, type Project } from "../layout/desk"
import { folderAt } from "../layout/folders"
import type { TrashPlace } from "../moves/box"
import { findProject } from "../projects/find"

/**
 * A place with a trash of its own: a project, the inbox, or the root for the
 * drafts that lie there. What a record says of where an item lay is relative to it.
 */
export type TrashHome = {
  /** From the desk's root, empty for the root itself. */
  path: string
  /** Absolute. */
  at: string
  /** The `folderId` of a project, by which the caller was let in; the root and the inbox have none. */
  id?: string
  audience: Audience
  trash: TrashPlace
}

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

/**
 * The homes a call is about, as far as the caller may see them: the root, the
 * inbox, then the projects by area. `areas` are those that were listed for it.
 */
export async function trashHomes(
  desk: Desk,
  { project, noProject }: TrashScope,
  signal?: AbortSignal,
): Promise<{ homes: TrashHome[]; areas: AreaProjects[] }> {
  if (project !== undefined) return { homes: [projectHome(desk, await findProject(desk, project, signal))], areas: [] }
  const own = [...(desk.sight.drafts ? [rootHome(desk)] : []), ...(desk.sight.inbox ? [inboxHome(desk)] : [])]
  if (noProject) return { homes: own, areas: [] }
  const areas = await listProjects(desk, signal)
  return {
    homes: [...own, ...areas.flatMap(({ projects }) => projects.map((found) => projectHome(desk, found)))],
    areas,
  }
}
