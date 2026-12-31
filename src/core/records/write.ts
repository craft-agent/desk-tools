import { randomBytes } from "node:crypto"
import { lstat, mkdir, open, rmdir, unlink } from "node:fs/promises"
import { basename, dirname, join, posix } from "node:path"
import { isToolError, ToolError } from "../errors"
import { hasSystemCode } from "../grant/store"
import { deskChanged } from "../layout/desk"
import { folderAt, isGone, mayNotMake, OWNER_FOLDER_MODE } from "../layout/folders"
import { realDisk, type Disk } from "../moves/disk"
import { codeOf, type Lie } from "../moves/failures"
import { lookAt } from "../moves/identity"
import { relocate, replace, type Item } from "../moves/move"
import type { TrashHome } from "../trash/places"
import { changedSince, type RecordNoun } from "./refusals"

/** A record is its owner's alone to read and to change. */
const RECORD_MODE = 0o600

/** A name with a dot is passed over among the records, so that no reader takes what is being written. */
const STAGE_PREFIX = ".new-"

const STAGE_RANDOM_BYTES = 6

/** What of a file's mode says who may read and change it. */
const PERMISSION_BITS = 0o7777

const notWritableMessage = (path: string) =>
  `What "${path}" needs cannot be made: a folder that this call changes may not be written. Change its permissions, then try again.`

/** By its reason, what a refusal of the move says of a record, whose own words would name the file it is written in. */
const MOVE_REFUSALS: Readonly<Record<string, (path: string) => string>> = {
  no_hard_links: (path) =>
    `"${path}" cannot be made: its volume makes no hard link, which writing without overwriting needs. A person writes it with their own tools.`,
  other_volume: (path) =>
    `"${path}" cannot be made: its folder and the trash of the records do not lie on one volume, which writing without overwriting needs. A person writes it with their own tools.`,
  not_writable: notWritableMessage,
}

/** The refusal of a call that may not write a folder which it would change. */
export function cannotMake(path: string, cause?: unknown): ToolError {
  return new ToolError("forbidden", notWritableMessage(path), { cause, details: { reason: "not_writable" } })
}

/** The failure of a call that finds something where it was about to make it. */
export function appearedError(path: string, noun: RecordNoun = "project"): ToolError {
  return changedSince(`"${path}" appeared while the call ran.`, noun)
}

export function notARecordsFolder(path: string): ToolError {
  const message = `"${path}" is out of reach. A folder of the records is a folder of its own, no link and no file.`
  return new ToolError("forbidden", message, { details: { reason: "out_of_reach" } })
}

/** A refusal of the move in words that name the record at `path`; its code and its reason stay. */
function retold(error: ToolError, path: string): ToolError {
  const words = MOVE_REFUSALS[String(error.details?.reason)]
  if (words === undefined) return error
  const lies = (error.details?.lies as Lie[] | undefined)?.map(({ at }) => ({ path, at }))
  const message = [words(path), ...(lies ?? []).map(({ at }) => `A file of "${path}" lies at "${at}".`)].join(" ")
  const details = { ...error.details, ...(lies && { lies }) }
  return new ToolError(error.code, message, { cause: error, details })
}

/**
 * An error of the system as a refusal, or by its code alone, since its message
 * holds paths, as that of a move names the place where the record is written.
 */
function writeFailure(error: unknown, path: string): unknown {
  if (isToolError(error)) return retold(error, path)
  if (mayNotMake(error)) return cannotMake(path, error)
  if (isGone(error)) return deskChanged()
  return new ToolError("upstream_error", `"${path}" could not be made: ${codeOf(error)}.`, { cause: error })
}

/** Makes one folder; false where the name is taken. */
export async function makeFolder(at: string, mode: number | undefined, path: string): Promise<boolean> {
  try {
    await mkdir(at, { mode })
  } catch (error) {
    if (hasSystemCode(error, "EEXIST")) return false
    throw writeFailure(error, path)
  }
  return true
}

/** A failure of the move that puts a written record in its place, of which `file` is from the desk's root. */
function moveFailure(error: unknown, file: string, noun: RecordNoun): unknown {
  if (!isToolError(error) || error.details?.reason !== "taken") return writeFailure(error, file)
  const appeared = appearedError(file, noun)
  // Where the record that was to be replaced could not go back, the caller has to learn where it is.
  const lies = error.details.lies as Lie[] | undefined
  if (lies === undefined) return appeared
  const message = [appeared.message, ...lies.map(({ at }) => `The version before lies at "${at}".`)].join(" ")
  return new ToolError(appeared.code, message, { cause: error, details: { lies } })
}

/**
 * Writes a text whole into a file of its own, in a new folder beside the place
 * that it is for, and hands it to `place`. That folder and what is left of the
 * file in it are taken away afterwards, whatever `place` did. `mode` is that of
 * the file where it is not to be a new record's.
 */
async function withStaged<T>(
  beside: string,
  name: string,
  text: string,
  place: (staged: Item) => Promise<T>,
  mode?: number,
): Promise<T> {
  const folder = join(beside, `${STAGE_PREFIX}${randomBytes(STAGE_RANDOM_BYTES).toString("hex")}`)
  await mkdir(folder, { mode: OWNER_FOLDER_MODE })
  const at = join(folder, name)
  try {
    const handle = await open(at, "wx", RECORD_MODE)
    try {
      await handle.writeFile(text)
      // Not with `open`, which leaves out what the process's mask takes away.
      if (mode !== undefined) await handle.chmod(mode)
      await handle.sync()
    } finally {
      await handle.close()
    }
    const found = await lookAt(realDisk, at)
    if (found === undefined) throw deskChanged()
    return await place({ at, found })
  } finally {
    await unlink(at).catch(() => {})
    await rmdir(folder).catch(() => {})
  }
}

/**
 * Writes a record where there is none, whole or not at all and over nothing.
 * `home` is that of the records of its kind and `file` the record's place, from
 * the desk's root. The folders of records that are missing are made for their
 * owner alone and added to `made`, which holds them also where a later step
 * fails.
 */
export async function writeNewRecord(
  disk: Disk,
  home: TrashHome,
  file: string,
  text: string,
  made: string[],
  noun: RecordNoun = "project",
): Promise<void> {
  const from = posix.relative(home.path, file)
  const [areaFolder, entry] = [posix.dirname(from), posix.basename(from)]
  const beside = join(home.at, areaFolder)
  for (const [at, path] of [
    [home.at, home.path],
    [beside, posix.dirname(file)],
  ] as const) {
    if ((await folderAt(at)) !== undefined) continue
    if (await makeFolder(at, OWNER_FOLDER_MODE, path)) made.push(path)
    else if ((await folderAt(at)) === undefined) throw notARecordsFolder(path)
  }
  const facts = { from, bytes: Buffer.byteLength(text), files: 1 }
  try {
    await withStaged(beside, entry, text, (staged) =>
      relocate(disk, staged, join(beside, entry), home.trash, facts, home.trash),
    )
  } catch (error) {
    throw moveFailure(error, file, noun)
  }
}

/**
 * Puts a new text in the place of the record at `file`, with the mode that it
 * has. `over` is the record as it was found, and nothing is written where
 * anything else lies there by then. Resolves with the entry of the records'
 * trash that the version before went into.
 */
export async function replaceRecord(
  disk: Disk,
  home: TrashHome,
  file: string,
  over: Item,
  text: string,
  noun: RecordNoun = "project",
): Promise<string> {
  const from = posix.relative(home.path, file)
  const beside = dirname(over.at)
  const facts = {
    item: { from, bytes: Buffer.byteLength(text), files: 1 },
    over: { from, bytes: Number(over.found.size ?? 0), files: 1 },
  }
  try {
    const { mode } = await lstat(over.at)
    // A folder on the way can have become a link, which the same file would then be reached through.
    for (const [at, path] of [
      [home.at, home.path],
      [beside, posix.dirname(file)],
    ] as const) {
      if ((await folderAt(at)) === undefined) throw notARecordsFolder(path)
    }
    const place = (staged: Item) => replace(disk, staged, over, home.trash, home.trash, facts)
    const { replaced } = await withStaged(beside, basename(over.at), text, place, mode & PERMISSION_BITS)
    return replaced!
  } catch (error) {
    throw moveFailure(error, file, noun)
  }
}
