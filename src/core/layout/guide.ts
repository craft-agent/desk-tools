import { lstat, realpath, stat } from "node:fs/promises"
import { basename, dirname, join } from "node:path"
import { throwIfAborted } from "../abort"
import { deskFolderIds, listProjects, type Desk } from "./desk"
import { folderAt, isGone } from "./folders"
import { nameKey } from "./names"

export const GUIDE_STATES = ["there", "none", "refused", "unreadable"] as const

/**
 * What lies under the guide's name in a place: a guide, nothing, something that
 * is not to be read as one, or what cannot be looked at.
 */
export type GuideState = (typeof GUIDE_STATES)[number]

/** The regular file a link leads to in the end, or `undefined` when it leads to none. */
async function fileAtEnd(link: string): Promise<string | undefined> {
  try {
    const file = await realpath(link)
    return (await stat(file)).isFile() ? file : undefined
  } catch {
    return undefined
  }
}

/**
 * Whether a file lies below a folder of one of these ids. The folders on the
 * way up are compared and not the spelling of the path, since one folder can be
 * reached by paths that do not start alike.
 */
export async function liesBelow(file: string, ids: ReadonlySet<string>): Promise<boolean> {
  let folder = dirname(file)
  for (;;) {
    const id = await folderAt(folder)
    if (id !== undefined && ids.has(id)) return true
    if (dirname(folder) === folder) return false
    folder = dirname(folder)
  }
}

/** Whether the folder of this id is an area or a project whose guide the caller may see. */
async function isSeenPlace(desk: Desk, id: string, signal: AbortSignal | undefined): Promise<boolean> {
  for (const { area, projects } of await listProjects(desk, signal)) {
    if (projects.some((project) => project.id === id)) return true
    if ((desk.sight.area(area) || projects.length > 0) && (await folderAt(area.path)) === id) return true
  }
  return false
}

/**
 * A link is a guide only where what it leads to in the end has the guide's name
 * and, on the desk, is itself a guide that the caller may see: else it could
 * hand over a stranger's text as the person's instructions, or what a hidden
 * project holds. A way that does not pass the root can still pass a folder of
 * the desk that is mounted a second time, and then leads nowhere allowed.
 */
async function linkState(desk: Desk, link: string, signal: AbortSignal | undefined): Promise<GuideState> {
  const file = await fileAtEnd(link)
  if (file === undefined || nameKey(basename(file)) !== nameKey(desk.layout.guide)) return "refused"
  const root = await folderAt(desk.layout.root)
  if (root === undefined) return "refused"
  if (!(await liesBelow(file, new Set([root])))) {
    const places = await deskFolderIds(desk, signal)
    return places !== undefined && !(await liesBelow(file, places)) ? "there" : "refused"
  }
  const folder = await folderAt(dirname(file))
  if (folder === root) return "there"
  return folder !== undefined && (await isSeenPlace(desk, folder, signal)) ? "there" : "refused"
}

/** What lies under the guide's name in the root, an area or a project. Nothing is opened. */
export async function guideState(desk: Desk, folder: string, signal?: AbortSignal): Promise<GuideState> {
  throwIfAborted(signal)
  const path = join(folder, desk.layout.guide)
  let stats
  try {
    stats = await lstat(path)
  } catch (error) {
    return isGone(error) ? "none" : "unreadable"
  }
  if (stats.isSymbolicLink()) return linkState(desk, path, signal)
  return stats.isFile() ? "there" : "refused"
}
