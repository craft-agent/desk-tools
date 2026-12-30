import { hasSystemCode } from "../grant/store"
import { kindOf, type ItemKind } from "../items/kind"
import { folderId, isGone } from "../layout/folders"
import type { Disk } from "./disk"

/**
 * What tells an item from another. `id` is its device and number, `born` the
 * time it was made; `size` and `changed`, the time its content changed, are
 * those of what is no folder and no link. `target` is what a link says, as its
 * bytes with one character each (`latin1`), since they need not be UTF-8.
 */
export type Identity = {
  kind: ItemKind
  id: string
  born: bigint
  size?: bigint
  changed?: bigint
  target?: string
}

/** What a look at a path finds: the identity, and what a move reads beside it. */
export type Look = Identity & { links: bigint; atime: bigint; mtime: bigint }

/** Whether an item is moved by a hard link, and can so lie under several names: all but a folder and a link. */
export function hasFurtherNames(kind: ItemKind): boolean {
  return kind !== "folder" && kind !== "link"
}

/** The text of a link, or none where it has stopped being one since it was looked at. */
async function targetAt(disk: Disk, path: string): Promise<string | undefined> {
  try {
    return await disk.readlink(path)
  } catch (error) {
    if (isGone(error) || hasSystemCode(error, "EINVAL")) return undefined
    throw error
  }
}

/** What lies at a path, a link not followed; `undefined` where nothing does. */
export async function lookAt(disk: Disk, path: string): Promise<Look | undefined> {
  let stats
  try {
    stats = await disk.lstat(path)
  } catch (error) {
    if (isGone(error)) return undefined
    throw error
  }
  const kind = kindOf(stats)
  return {
    kind,
    id: folderId(stats),
    born: stats.birthtimeNs,
    ...((kind === "file" || kind === "other") && { size: stats.size, changed: stats.mtimeNs }),
    ...(kind === "link" && { target: await targetAt(disk, path) }),
    links: stats.nlink,
    atime: stats.atimeNs,
    mtime: stats.mtimeNs,
  }
}

/**
 * Whether nothing of an item differs. A number that was freed can be given to a
 * new file at once, and only the times then tell the two apart, so this is what
 * is asked right before the first step of a move.
 */
export function isUnchanged(look: Identity, item: Identity): boolean {
  return isSame(look, item) && look.born === item.born && look.size === item.size && look.changed === item.changed
}

/**
 * Whether two names hold one item: asked after a step, while a name still holds
 * the file and its number cannot be given away. What is written into it in the
 * meantime goes along.
 */
export function isSame(look: Identity, item: Identity): boolean {
  return look.kind === item.kind && look.id === item.id && look.target === item.target
}

/** Whether a name holds the item, also as a link that was made anew, which only its target tells. */
export function holds(look: Identity | undefined, item: Identity): boolean {
  if (look === undefined) return false
  return item.kind === "link" ? look.kind === "link" && look.target === item.target : isSame(look, item)
}

/**
 * Whether the name that the first step made or filled holds the item as it was
 * found. No name of the call held it before that step, so its number alone does
 * not prove it; the time it was made is left out, since not every system gives
 * one that a new name does not change.
 */
export function isAsFound(look: Identity | undefined, item: Identity): boolean {
  return holds(look, item) && look?.size === item.size && look?.changed === item.changed
}
