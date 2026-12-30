import { constants, type BigIntStats } from "node:fs"
import { access, lstat } from "node:fs/promises"
import { dirname } from "node:path"
import { ToolError } from "../errors"
import { folderId, isGone, mayNotMake } from "../layout/folders"
import { notWritableError, otherVolumeError, outOfReachError, overlapError, staleError } from "../moves/failures"
import type { TrashHome } from "../trash/places"
import type { Movable } from "./reach"
import { judgeAll } from "./refusals"

/** To move something out of a folder or into one, it has to be written and entered. */
const CHANGE_ACCESS = constants.W_OK | constants.X_OK

/** An item of a call with what `lstat` says of it, and the path that the call gave. */
type Seen = { item: Movable; stats: BigIntStats; path: string }

/** What a look at a path gives, or `undefined` where nothing is there. */
async function statsIfThere(path: string): Promise<BigIntStats | undefined> {
  try {
    return await lstat(path, { bigint: true })
  } catch (error) {
    if (isGone(error)) return undefined
    throw error
  }
}

/** What stood there a moment ago, at the stage before this one. */
async function statsOf(at: string, path: string): Promise<BigIntStats> {
  const stats = await statsIfThere(at)
  if (stats === undefined) throw staleError(path)
  return stats
}

/** What two items of a call are told that are one file under two names, by the paths the call gave. */
export function oneFileMessage(first: string, second: string): string {
  return `"${first}" and "${second}" are one file under two names. Move one of them in a call of its own.`
}

/**
 * The refusal of each item that touches another: the later of two that are one,
 * and the inner of two that lie in one another.
 */
function overlaps(seen: readonly Seen[]): Map<Seen, ToolError> {
  const refused = new Map<Seen, ToolError>()
  const refuse = (one: Seen, message: string) => {
    if (!refused.has(one)) refused.set(one, overlapError(message))
  }
  const liesIn = (inner: Seen, outer: Seen) => {
    if (inner.item.path.startsWith(`${outer.item.path}/`)) {
      refuse(inner, `"${inner.path}" lies in "${outer.path}". Give one of them.`)
    }
  }
  for (const [index, second] of seen.entries()) {
    for (const first of seen.slice(0, index)) {
      if (second.item.path === first.item.path) {
        refuse(second, `"${first.path}" and "${second.path}" are one item. Give it once.`)
      } else if (folderId(second.stats) === folderId(first.stats)) {
        refuse(second, oneFileMessage(first.path, second.path))
      } else {
        liesIn(second, first)
        liesIn(first, second)
      }
    }
  }
  return refused
}

export async function requireAccess(folder: string, path: string): Promise<void> {
  try {
    await access(folder, CHANGE_ACCESS)
  } catch (error) {
    if (mayNotMake(error)) throw notWritableError(path, error)
    throw isGone(error) ? staleError(path, error) : error
  }
}

/**
 * The folder that is written to for the trash of a home, with what `lstat` says
 * of the trash where it is there. One that is no folder of its own is refused.
 */
export async function trashTaker({ at, trash }: TrashHome): Promise<{ at: string; stats?: BigIntStats }> {
  const stats = await statsIfThere(trash.at)
  if (stats !== undefined && !stats.isDirectory()) throw outOfReachError(trash.path)
  // A trash that is not there yet is made in its home.
  return stats === undefined ? { at } : { at: trash.at, stats }
}

/** What a move of one item into its trash needs of the volume and of the folders it changes. */
async function requireMovable({ item, stats, path }: Seen): Promise<void> {
  const { at, home } = item
  const parent = dirname(at)
  const taker = await trashTaker(home)
  const from = await statsOf(parent, path)
  const to = taker.stats ?? (await statsOf(taker.at, path))
  // Folders are compared with a folder: some file systems give a file another device number than the folder it is in.
  if (from.dev !== to.dev || (stats.isDirectory() && stats.dev !== from.dev)) throw otherVolumeError(path)
  await requireAccess(parent, path)
  await requireAccess(taker.at, path)
  // A folder that gets another parent is changed itself.
  if (stats.isDirectory()) await requireAccess(at, path)
}

/**
 * Judges every item by a few looks, before anything in one is walked: that no
 * two of them touch, that each can go into its trash on one volume, and that
 * the folders the move changes may be written.
 */
export async function checkMovables(items: readonly Movable[], paths: readonly string[]): Promise<void> {
  const seen: Seen[] = []
  for (const [index, item] of items.entries()) {
    const path = paths[index]!
    seen.push({ item, path, stats: await statsOf(item.at, path) })
  }
  const overlapping = overlaps(seen)
  await judgeAll(seen, paths, async (one) => {
    const overlap = overlapping.get(one)
    if (overlap) throw overlap
    await requireMovable(one)
  })
}
