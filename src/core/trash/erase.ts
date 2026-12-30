import { chmodSync, lstatSync, opendirSync, readFileSync, rmdirSync, unlinkSync, type BigIntStats } from "node:fs"
import { basename, dirname, join } from "node:path"
import { setImmediate as nextTurn } from "node:timers/promises"
import { hasSystemCode } from "../grant/store"
import { kindOf } from "../items/kind"
import { hasReplacedBytes, isSystemFile } from "../items/walk"
import { folderId } from "../layout/folders"
import { codeOf } from "../moves/failures"

/**
 * What a deletion works with. A name is taken from the folder that is current,
 * so that no folder on the way to it can be swapped for a link between a look
 * and the step after it.
 */
export type EraseDisk = {
  cwd: () => string
  chdir: (path: string) => void
  lstat: (path: string) => BigIntStats
  /** The first names of the current folder, at most `most`, `skip` left out. */
  names: (most: number, skip?: string) => string[]
  unlink: (name: string) => void
  rmdir: (name: string) => void
  /** Changes the mode of the current folder. */
  chmodCurrent: (mode: number) => void
  /** The paths that something is mounted at, where the system tells. */
  mountPoints: () => ReadonlySet<string>
}

/** What kept a box from being deleted: a path in the box, empty for the box itself. */
export type Kept = {
  path: string
  why: string
  /** Nothing of what the box held is deleted. */
  untouched: boolean
  interrupted?: true
}

export type EraseOptions = {
  /** What the last comparison saw: the `entryMark` of every entry of the box, by its path in it. */
  compared: ReadonlyMap<string, string>
  disk?: EraseDisk
  signal?: AbortSignal
  /** The `folderId` of the file that the box is a leftover of, which has to keep another name. */
  leftover?: string
}

/** A folder on the way down, by its name in the one above; the first one by its whole path. */
type Frame = { name: string; id: string; pending: string[] }

type Walk = {
  disk: EraseDisk
  frames: Frame[]
  /** The name of the current folder that a step is about, empty for the folder itself. */
  at: string
  volume: bigint
  mounts: ReadonlySet<string>
  compared: ReadonlyMap<string, string>
  leftover: string | undefined
  /** Something is deleted. */
  deleted: boolean
}

/** How many names of a folder are listed at once. */
const NAMES_AT_ONCE = 256
/** How many entries go before the walk lets an interrupt be heard. */
const ENTRIES_PER_TURN = 200
const OWNER_ALL = 0o700
const PERMISSION_BITS = 0o7777
/** The line of a mount in `/proc/self/mountinfo` gives the path it is mounted at as this field. */
const MOUNT_POINT_FIELD = 4

const ANOTHER_VOLUME = "holds a folder of another volume"
const CHANGED = "changed while it was being deleted"
const ONLY_NAME = "is the only name of its file by now"
const INTERRUPTED = "interrupted"

/**
 * What tells an entry of a box from another one at its name: a folder by its
 * number, since what lies in it is told by itself, and all else by its kind,
 * number, size and the time its content changed.
 */
export function entryMark(stats: BigIntStats): string {
  if (stats.isDirectory()) return folderId(stats)
  return `${kindOf(stats)}:${folderId(stats)}:${stats.size}:${stats.mtimeNs}`
}

function mountPoints(): ReadonlySet<string> {
  let table: string
  try {
    table = readFileSync("/proc/self/mountinfo", "utf8")
  } catch {
    return new Set()
  }
  const unescaped = (path: string) => path.replace(/\\([0-7]{3})/g, (_, code) => String.fromCharCode(parseInt(code, 8)))
  return new Set(table.split("\n").map((line) => unescaped(line.split(" ")[MOUNT_POINT_FIELD] ?? "")))
}

export const realEraseDisk: EraseDisk = {
  cwd: () => process.cwd(),
  chdir: (path) => process.chdir(path),
  lstat: (path) => lstatSync(path, { bigint: true }),
  names(most, skip) {
    const folder = opendirSync(".")
    try {
      const names: string[] = []
      while (names.length < most) {
        const entry = folder.readSync()
        if (entry === null) break
        if (entry.name !== skip) names.push(entry.name)
      }
      return names
    } finally {
      folder.closeSync()
    }
  },
  unlink: (name) => unlinkSync(name),
  rmdir: (name) => rmdirSync(name),
  chmodCurrent: (mode) => chmodSync(".", mode),
  mountPoints,
}

class KeptError extends Error {
  constructor(
    readonly path: string,
    readonly why: string,
  ) {
    super(why)
  }
}

/** The path below the box of what a step is about. */
function inBox({ frames, at }: Walk): string {
  return join(...frames.slice(2).map((frame) => frame.name), at).replace(/^\.$/, "")
}

function keptError(walk: Walk, why: string): KeptError {
  return new KeptError(inBox(walk), why)
}

/**
 * Fails where the current folder is not the last one that the walk went into, or
 * no longer lies in the box: one that somebody moves away stays the current one,
 * and would take the walk with it. The folders above it are asked for up to the
 * trash, and not its path, which the system cannot give of one that lies deep.
 */
function requireInPlace(walk: Walk): void {
  const { disk, frames } = walk
  let above = "."
  for (let index = frames.length - 1; index >= 0; index -= 1) {
    let found: string | undefined
    try {
      found = folderId(disk.lstat(above))
    } catch {
      found = undefined
    }
    if (found !== frames[index]!.id) throw keptError(walk, CHANGED)
    above = above === "." ? ".." : `../${above}`
  }
}

function isMissing(error: unknown): boolean {
  return hasSystemCode(error, "ENOENT")
}

/** What lies under a name of the current folder, or `undefined` where nothing does. */
function statsHere(walk: Walk, name: string): BigIntStats | undefined {
  try {
    return walk.disk.lstat(name)
  } catch (error) {
    if (isMissing(error)) return undefined
    throw error
  }
}

/** Looks at an entry right before the step about it, once the current folder is known to lie where it has to. */
function lookAtEntry(walk: Walk, name: string): BigIntStats | undefined {
  walk.at = name
  requireInPlace(walk)
  return statsHere(walk, name)
}

/** Fails where an entry is not the one that the last comparison saw; what the system leaves is in none. */
function requireCompared(walk: Walk, name: string, stats: BigIntStats): void {
  const mark = walk.compared.get(inBox(walk))
  const isAsSeen = mark === undefined ? isSystemFile(name, stats.isFile()) : mark === entryMark(stats)
  if (!isAsSeen) throw keptError(walk, CHANGED)
}

/** Fails where a folder of the current one lies on another volume than the trash, or something is mounted at it. */
function requireOwnVolume(walk: Walk, name: string, stats: BigIntStats): void {
  const path = join(...walk.frames.map((frame) => frame.name), name)
  if (stats.dev !== walk.volume || walk.mounts.has(path)) throw keptError(walk, ANOTHER_VOLUME)
}

/** Removes a name of the current folder that is no folder, as `stats` found it. */
function remove(walk: Walk, name: string, stats: BigIntStats): void {
  if (walk.leftover !== undefined && folderId(stats) === walk.leftover && stats.nlink <= 1n) {
    throw keptError(walk, ONLY_NAME)
  }
  try {
    walk.disk.unlink(name)
  } catch (error) {
    if (!isMissing(error)) throw error
  }
  walk.deleted = true
}

/** Goes into a folder of the current one, and gives its owner the right to empty it. */
function enter(walk: Walk, name: string, stats: BigIntStats): void {
  const { disk, frames } = walk
  const mode = Number(stats.mode) & PERMISSION_BITS
  disk.chdir(name)
  frames.push({ name, id: folderId(stats), pending: [] })
  walk.at = ""
  requireInPlace(walk)
  if ((mode & OWNER_ALL) !== OWNER_ALL) disk.chmodCurrent(mode | OWNER_ALL)
}

/** Takes away the current folder, which is empty by now, from the one above. */
function leave(walk: Walk): void {
  const { name, id } = walk.frames.pop()!
  walk.disk.chdir("..")
  const stats = lookAtEntry(walk, name)
  if (stats !== undefined && folderId(stats) !== id) throw keptError(walk, CHANGED)
  walk.disk.rmdir(name)
  // A folder that the box has for itself holds nothing by now, and goes without a loss.
  if (walk.frames.length > 2) walk.deleted = true
}

/** One entry of the current folder: false once the box is gone. */
function step(walk: Walk, last: string): boolean {
  const { disk, frames } = walk
  const frame = frames.at(-1)!
  const isBox = frames.length === 2
  walk.at = ""
  if (frame.pending.length === 0) frame.pending = disk.names(NAMES_AT_ONCE, isBox ? last : undefined)
  const name = frame.pending.pop()
  if (name === undefined) {
    const record = isBox ? lookAtEntry(walk, last) : undefined
    if (record !== undefined) {
      requireCompared(walk, last, record)
      remove(walk, last, record)
    }
    leave(walk)
    return !isBox
  }
  const stats = lookAtEntry(walk, name)
  if (stats === undefined) {
    // A listed name that is not found under its own spelling would be listed for ever.
    if (hasReplacedBytes(name)) throw keptError(walk, "has a name that cannot be read")
    return true
  }
  if (stats.isDirectory()) requireOwnVolume(walk, name, stats)
  requireCompared(walk, name, stats)
  if (stats.isDirectory()) enter(walk, name, stats)
  else remove(walk, name, stats)
  return true
}

/** The folder the process is in, which may be gone. */
function whereNow(disk: EraseDisk): string {
  try {
    return disk.cwd()
  } catch {
    return "/"
  }
}

/** Takes the process back to where it was, or to the root where that folder is gone. */
function goBack(disk: EraseDisk, to: string): void {
  try {
    disk.chdir(to)
  } catch {
    disk.chdir("/")
  }
}

/** Goes down the way again after the process was elsewhere. */
function comeBack(walk: Walk): void {
  for (const [index, { name, id }] of walk.frames.entries()) {
    walk.disk.chdir(name)
    if (folderId(walk.disk.lstat(".")) !== id) throw keptError(walk, index === 0 ? "its trash changed" : CHANGED)
  }
  // A link that was left where a folder was moved away leads to the very same folder.
  requireInPlace(walk)
}

/**
 * Deletes one box with what the last comparison saw in it, `last` of its own
 * files after all the rest. An entry that was not seen or differs ends it, as
 * it lies. A link is removed and never followed, no folder of another volume is
 * entered, only folders below the box get another mode, and nothing is removed
 * or changed in a folder that no longer lies in the box. What stops it leaves
 * what is not deleted yet and is given back. It lets an interrupt be heard
 * between two entries; from a look to the step after it nothing else of the
 * process runs.
 */
export async function eraseBox(
  box: { at: string; id: string },
  last: string,
  { compared, disk = realEraseDisk, signal, leftover }: EraseOptions,
): Promise<Kept | undefined> {
  let walk: Walk | undefined
  const kept = (path: string, why: string): Kept => ({ path, why, untouched: !walk?.deleted })
  const interrupted = (): Kept => ({ ...kept("", INTERRUPTED), interrupted: true })
  if (signal?.aborted) return interrupted()
  const from = whereNow(disk)
  const trash = dirname(box.at)
  try {
    const stats = disk.lstat(trash)
    const mounts = disk.mountPoints()
    walk = { disk, frames: [], at: "", volume: stats.dev, mounts, compared, leftover, deleted: false }
    disk.chdir(trash)
    walk.frames.push({ name: trash, id: folderId(stats), pending: [] })
    requireInPlace(walk)
    const name = basename(box.at)
    const found = disk.lstat(name)
    if (!found.isDirectory() || folderId(found) !== box.id) return kept("", CHANGED)
    requireOwnVolume(walk, name, found)
    enter(walk, name, found)
    for (let entries = 1; step(walk, last); entries += 1) {
      if (entries % ENTRIES_PER_TURN > 0) continue
      goBack(disk, from)
      await nextTurn()
      if (signal?.aborted) return interrupted()
      comeBack(walk)
    }
    return undefined
  } catch (error) {
    if (error instanceof KeptError) return kept(error.path, error.why)
    // Where the box is left already, a step failed on the box itself.
    return kept(walk && walk.frames.length > 1 ? inBox(walk) : "", codeOf(error))
  } finally {
    goBack(disk, from)
  }
}
