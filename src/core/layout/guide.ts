import { constants } from "node:fs"
import { lstat, open, realpath, stat, type FileHandle } from "node:fs/promises"
import { basename, dirname, join } from "node:path"
import { throwIfAborted } from "../abort"
import { isAbortError } from "../errors"
import { readAtMost } from "../json-file"
import { deskFolderIds, listProjects, type Desk } from "./desk"
import { folderAt, folderId, isDenied, isGone } from "./folders"
import { nameKey } from "./names"

export const GUIDE_STATES = ["there", "none", "refused", "unreadable"] as const

/**
 * What lies under the guide's name in a place: a guide, nothing, something that
 * is not to be read as one, or what cannot be looked at.
 */
export type GuideState = (typeof GUIDE_STATES)[number]

/** `file` is the real path of the regular file in the end, `id` what tells it from another: its device and number. */
type JudgedGuide = { state: "there"; file: string; id: string }

export type FoundGuide = JudgedGuide | { state: Exclude<GuideState, "there"> }

export type GuideReading =
  | { state: "there"; text: string; bytes: number }
  | { state: "too_long"; bytes: number }
  | { state: Exclude<GuideState, "there"> }

const REFUSED = { state: "refused" } as const

const UNREADABLE = { state: "unreadable" } as const

/** The regular file a link leads to in the end, or `undefined` when it leads to none. */
async function fileAtEnd(link: string): Promise<JudgedGuide | undefined> {
  try {
    const file = await realpath(link)
    const stats = await stat(file, { bigint: true })
    return stats.isFile() ? { state: "there", file, id: folderId(stats) } : undefined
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
async function findLinked(desk: Desk, link: string, signal: AbortSignal | undefined): Promise<FoundGuide> {
  const target = await fileAtEnd(link)
  if (target === undefined || nameKey(basename(target.file)) !== nameKey(desk.layout.guide)) return REFUSED
  const root = await folderAt(desk.layout.root)
  if (root === undefined) return REFUSED
  if (!(await liesBelow(target.file, new Set([root])))) {
    const places = await deskFolderIds(desk, signal)
    return places !== undefined && !(await liesBelow(target.file, places)) ? target : REFUSED
  }
  const folder = await folderAt(dirname(target.file))
  if (folder === root) return target
  return folder !== undefined && (await isSeenPlace(desk, folder, signal)) ? target : REFUSED
}

/** What lies under the guide's name in the root, an area or a project, and which file it is. Nothing is opened. */
export async function findGuide(desk: Desk, folder: string, signal?: AbortSignal): Promise<FoundGuide> {
  throwIfAborted(signal)
  const path = join(folder, desk.layout.guide)
  let stats
  try {
    stats = await lstat(path, { bigint: true })
  } catch (error) {
    return isGone(error) ? { state: "none" } : UNREADABLE
  }
  if (stats.isSymbolicLink()) return findLinked(desk, path, signal)
  return stats.isFile() ? { state: "there", file: path, id: folderId(stats) } : REFUSED
}

export async function guideState(desk: Desk, folder: string, signal?: AbortSignal): Promise<GuideState> {
  return (await findGuide(desk, folder, signal)).state
}

function textOf(bytes: Buffer): GuideReading {
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes)
    return { state: "there", text, bytes: bytes.length }
  } catch {
    return UNREADABLE
  }
}

/**
 * The text of a guide that was judged, read from one handle. The file is opened
 * without following a link and without blocking, and taken only when it is the
 * very file that was judged: what changed in between was not. No more is read
 * than tells that it is longer than `maxBytes`.
 */
export async function readFound(
  { file, id }: JudgedGuide,
  maxBytes: number,
  signal?: AbortSignal,
): Promise<GuideReading> {
  let handle: FileHandle
  try {
    handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  } catch (error) {
    return isDenied(error) ? UNREADABLE : REFUSED
  }
  try {
    const stats = await handle.stat({ bigint: true })
    if (!stats.isFile() || folderId(stats) !== id) return REFUSED
    const size = Number(stats.size)
    if (size > maxBytes) return { state: "too_long", bytes: size }
    const bytes = await readAtMost(handle, maxBytes + 1, signal)
    return bytes.length > maxBytes ? { state: "too_long", bytes: bytes.length } : textOf(bytes)
  } catch (error) {
    if (isAbortError(error)) throw error
    return UNREADABLE
  } finally {
    await handle.close()
  }
}

/**
 * The guide of a place with its text, without a byte order mark. Text that is
 * no UTF-8 is `unreadable`. `id` is that of the file that was judged, so that
 * one file can be told where it stands as two guides.
 */
export async function readGuide(
  desk: Desk,
  folder: string,
  maxBytes: number,
  signal?: AbortSignal,
): Promise<GuideReading & { id?: string }> {
  const found = await findGuide(desk, folder, signal)
  return found.state === "there" ? { ...(await readFound(found, maxBytes, signal)), id: found.id } : found
}
