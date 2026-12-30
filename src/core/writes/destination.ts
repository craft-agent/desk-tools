import { basename, dirname, join } from "node:path"
import { ToolError } from "../errors"
import { hasSystemCode } from "../grant/store"
import { pathIn, withinPathBytes } from "../items/fields"
import { isInstructions } from "../items/instructions"
import { noPermission } from "../items/places"
import type { Measure } from "../items/walk"
import { isDenied, isGone, mayNotMake } from "../layout/folders"
import { nameKey } from "../layout/names"
import { realDisk, type Disk } from "../moves/disk"
import { notWritableError, otherVolumeError, overlapError, staleError } from "../moves/failures"
import { hasFurtherNames, holds, lookAt, type Identity, type Look } from "../moves/identity"
import { oneFileMessage, requireAccess } from "./checks"
import { requireWay, type Way } from "./way"

/** A place that a move puts an item at: the way below a folder of the desk, and the item's name there. */
export type Destination = {
  /** From the desk's root, as results and errors give it. */
  path: string
  /** The folder of the desk that the way starts at, absolute. */
  base: string
  /** The names below `base`; the last one is the item's. */
  names: readonly string[]
  /** How many folders on the way, from the first, may be repositories. */
  repositoriesAllowed: number
  /** Tells whether any further folder on the way is a repository. */
  isRepository: (at: string) => Promise<boolean>
}

/** What comes to a destination, and whether a file that lies there may give way to it. */
export type Arriving = { found: Identity; replace: boolean }

/** A destination as it was found. */
export type Landing = {
  /** Absolute. */
  at: string
  /** The nearest folder on the way that is there. */
  folder: string
  /** What lies at the name by now. */
  there?: Look
  /** The file there that gives way, which a move takes into a trash first. */
  over?: { at: string; found: Look }
}

/** A folder that was made on the way: from the desk's root, and by the way to it from the base of the destination. */
export type Made = { path: string; way: Way }

/** What a move needs of the volume and of the folders it changes. */
export type Room = {
  /** The item where it lies now, absolute. */
  at: string
  /** What the errors name. */
  path: string
  /** The nearest folder on the way to the destination that is there. */
  into: string
  /** Further folders that the move writes into. */
  also: readonly string[]
}

/** An item of a call: what it moves and which item that is, how the call named it, and the path it is to have. */
type Moving = { source: string; found: Pick<Identity, "id">; given: string; path: string }

function outOfReach(path: string): ToolError {
  const message = `"${path}" is out of reach: the way there goes through a link, a repository or something that is no folder.`
  return new ToolError("forbidden", message, { details: { reason: "out_of_reach" } })
}

function takenError(message: string): ToolError {
  return new ToolError("invalid_argument", message, { details: { reason: "taken" } })
}

async function lookOnWay(at: string, path: string): Promise<Look | undefined> {
  try {
    return await lookAt(realDisk, at)
  } catch (error) {
    if (isDenied(error)) throw noPermission(path)
    if (hasSystemCode(error, "ENAMETOOLONG")) throw outOfReach(path)
    throw error
  }
}

/**
 * The `folderId` of a folder of the way, or `undefined` where it is not there;
 * anything that is not the desk's own to go through is refused.
 */
async function folderOnWay(destination: Destination, at: string, index: number): Promise<string | undefined> {
  const look = await lookOnWay(at, destination.path)
  if (look === undefined) return undefined
  const isForeign = index >= destination.repositoriesAllowed && (await destination.isRepository(at))
  if (look.kind !== "folder" || isForeign) throw outOfReach(destination.path)
  return look.id
}

/** Makes one folder; false where one that somebody else made is there by now. */
async function makeFolder(at: string, mode: number | undefined, path: string): Promise<boolean> {
  try {
    await realDisk.mkdir(at, mode)
  } catch (error) {
    if (hasSystemCode(error, "EEXIST")) return false
    throw mayNotMake(error) ? notWritableError(path, error) : error
  }
  return true
}

/**
 * Goes down the way folder by folder. Without `making` it ends at the first
 * folder that is not there; with it, that one is made and noted in `made`.
 */
async function walkWay(destination: Destination, making?: { mode: number | undefined; made: Made[] }) {
  const { path, base, names } = destination
  // The base is a place of the desk itself, which the index -1 keeps from being taken for a repository.
  const id = await folderOnWay(destination, base, -1)
  if (id === undefined) throw outOfReach(path)
  const parts = path.split("/")
  let way: Way = [{ at: base, id }]
  for (const [index, name] of names.slice(0, -1).entries()) {
    const folder = way.at(-1)!.at
    const at = join(folder, name)
    let found = await folderOnWay(destination, at, index)
    let isMade = false
    if (found === undefined) {
      if (making === undefined) return { folder, complete: false }
      isMade = await makeFolder(at, making.mode, path)
      found = await folderOnWay(destination, at, index)
      if (found === undefined) throw staleError(path)
    }
    way = [...way, { at, id: found }]
    if (isMade) making!.made.push({ path: parts.slice(0, parts.length - names.length + index + 1).join("/"), way })
  }
  return { folder: way.at(-1)!.at, complete: true }
}

/**
 * Looks at the way to a destination and at its name. The name has to be free,
 * or hold the very same file, as an interrupted call leaves it, or hold a file
 * that gives way to a file.
 */
export async function landingAt(destination: Destination, { found, replace }: Arriving): Promise<Landing> {
  const { path, base, names } = destination
  const { folder, complete } = await walkWay(destination)
  const at = join(base, ...names)
  const there = complete ? await lookOnWay(at, path) : undefined
  if (there === undefined) return { at, folder }
  if (found.kind !== "folder" && holds(there, found)) return { at, folder, there }
  if (!hasFurtherNames(found.kind) || !hasFurtherNames(there.kind)) {
    throw takenError(`"${path}" is taken. Move what is there first.`)
  }
  if (!replace) throw takenError(`"${path}" is taken by a file. With replace: true that one goes into the trash.`)
  return { at, folder, there, over: { at, found: there } }
}

/** Refuses a move across volumes, and one that changes a folder which may not be written. */
export async function requireRoom({ at, path, into, also }: Room, disk: Disk = realDisk): Promise<void> {
  const statsOf = (of: string) =>
    disk.lstat(of).catch((error: unknown) => {
      throw isGone(error) ? staleError(path, error) : error
    })
  const item = await statsOf(at)
  const folders = [dirname(at), into, ...also]
  const [parent, ...others] = await Promise.all(folders.map(statsOf))
  // Folders are compared with a folder: some file systems give a file another device number than the folder it is in.
  const isMounted = item.isDirectory() && item.dev !== parent!.dev
  if (isMounted || others.some(({ dev }) => dev !== parent!.dev)) throw otherVolumeError(path)
  // A folder that gets another parent is changed itself.
  for (const folder of item.isDirectory() ? [...folders, at] : folders) await requireAccess(folder, path)
}

/**
 * The refusal of each item that touches an earlier one: one item twice, one
 * file under two names, two items for one place, and a place in another item's
 * place. Places are compared as a volume that folds case compares them, since
 * nothing lies there yet that could tell two spellings apart.
 */
export function destinationOverlaps<T extends Moving>(items: readonly T[]): Map<T, ToolError> {
  const refused = new Map<T, ToolError>()
  const refuse = (one: T, message: string) => {
    if (!refused.has(one)) refused.set(one, overlapError(message))
  }
  const liesIn = (inner: T, outer: T) => {
    if (!nameKey(inner.path).startsWith(`${nameKey(outer.path)}/`)) return
    refuse(inner, `"${inner.path}" lies in "${outer.path}". Move one of them in a call of its own.`)
  }
  for (const [index, second] of items.entries()) {
    for (const first of items.slice(0, index)) {
      if (second.source === first.source) {
        refuse(second, `"${first.given}" and "${second.given}" are one item. Give it once.`)
      } else if (second.found.id === first.found.id) {
        refuse(second, oneFileMessage(first.given, second.given))
      } else if (nameKey(second.path) === nameKey(first.path)) {
        refuse(second, `"${first.given}" and "${second.given}" would both lie at "${first.path}". Give one of them.`)
      } else {
        liesIn(second, first)
        liesIn(first, second)
      }
    }
  }
  return refused
}

/**
 * Takes the folders away again that are still empty, the innermost first. One
 * goes only where it and every folder above it, down from the base, still are
 * those that were found or made: what lies at their names by now can be
 * somebody else's.
 */
export async function unmakeWay(made: readonly Made[]): Promise<void> {
  for (const { path, way } of [...made].reverse()) {
    await requireWay(way, path)
      .then(() => realDisk.rmdir(way.at(-1)!.at))
      .catch(() => {})
  }
}

/**
 * Makes the folders of the way that are not there, one by one, and returns
 * those that this call made, the outermost first. One that appeared meanwhile
 * is judged like any that was there. Where it fails, none of them stays.
 */
export async function makeWay(destination: Destination, mode?: number): Promise<Made[]> {
  const made: Made[] = []
  try {
    await walkWay(destination, { mode, made })
  } catch (error) {
    await unmakeWay(made)
    throw error
  }
  return made
}

/** The refusal of an item that the call named and that does not say what it holds for instructions. */
export function instructionsError(given: string, files: readonly string[]): ToolError {
  const named = withinPathBytes(files)
  const list = named.map((file) => `"${file}"`).join(", ")
  const message = `"${given}" holds files that harnesses take for instructions: ${list}. Tell the person, and say instruction_files: true.`
  return new ToolError("invalid_argument", message, { details: { reason: "instruction_files", files: named } })
}

/**
 * What of an item harnesses would take for instructions where it comes to lie,
 * by paths from the desk's root: the item itself where its name or a folder on
 * the way makes it so, and what the walk found in it. The walk judges the
 * item's entries by the name the item has now, which has to be its new one.
 */
export function instructionsAt(
  { path, base, names }: Destination,
  { kind, instructions }: Pick<Measure, "kind" | "instructions">,
): string[] {
  const isTakenByPlace = names.some((name, index) =>
    isInstructions(name, names[index - 1] ?? basename(base), index < names.length - 1 ? "folder" : kind),
  )
  const inside = instructions.items.map((inItem) => pathIn(path, inItem))
  return [...new Set([...(isTakenByPlace ? [path] : []), ...inside])]
}
