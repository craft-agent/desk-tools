import { randomBytes } from "node:crypto"
import { mkdir, open, rmdir, unlink } from "node:fs/promises"
import { join, posix } from "node:path"
import { isToolError, ToolError } from "../errors"
import { hasSystemCode } from "../grant/store"
import { deskChanged } from "../layout/desk"
import { folderAt, isGone, mayNotMake, OWNER_FOLDER_MODE } from "../layout/folders"
import { realDisk, type Disk } from "../moves/disk"
import { codeOf } from "../moves/failures"
import { lookAt } from "../moves/identity"
import { relocate, type Item } from "../moves/move"
import type { TrashHome } from "../trash/places"

/** A record is its owner's alone to read and to change. */
const RECORD_MODE = 0o600

/** A name with a dot is passed over among the records, so that no reader takes what is being written. */
const STAGE_PREFIX = ".new-"

const STAGE_RANDOM_BYTES = 6

/** The refusal of a call that may not write a folder which it would change. */
export function cannotMake(path: string, cause?: unknown): ToolError {
  const message = `What "${path}" needs cannot be made: a folder that this call changes may not be written. Change its permissions, then try again.`
  return new ToolError("forbidden", message, { cause, details: { reason: "not_writable" } })
}

/** The failure of a call that finds something where it was about to make it. */
export function appearedError(path: string): ToolError {
  return new ToolError(
    "stale",
    `"${path}" appeared while the call ran. Look at the project again, then repeat the call.`,
  )
}

export function notARecordsFolder(path: string): ToolError {
  const message = `"${path}" is out of reach. A folder of the records is a folder of its own, no link and no file.`
  return new ToolError("forbidden", message, { details: { reason: "out_of_reach" } })
}

/**
 * An error of the system as a refusal, or by its code alone, since its message
 * holds paths, as that of a move names the place where the record is written.
 */
function writeFailure(error: unknown, path: string): unknown {
  if (isToolError(error)) {
    if (error.details?.reason !== "no_hard_links") return error
    const message = `"${path}" cannot be made: its volume makes no hard link, which writing without overwriting needs. A person writes it with their own tools.`
    return new ToolError(error.code, message, { cause: error, details: error.details })
  }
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

/**
 * Writes a text whole into a file of its own, in a new folder beside the place
 * that it is for, and hands it to `place`. That folder and what is left of the
 * file in it are taken away afterwards, whatever `place` did.
 */
async function withStaged<T>(
  beside: string,
  name: string,
  text: string,
  place: (staged: Item) => Promise<T>,
): Promise<T> {
  const folder = join(beside, `${STAGE_PREFIX}${randomBytes(STAGE_RANDOM_BYTES).toString("hex")}`)
  await mkdir(folder, { mode: OWNER_FOLDER_MODE })
  const at = join(folder, name)
  try {
    const handle = await open(at, "wx", RECORD_MODE)
    try {
      await handle.writeFile(text)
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
 * Writes the record of a project that has none, whole or not at all and over
 * nothing. `home` is that of the records and `file` the record's place, from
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
    if (isToolError(error) && error.details?.reason === "taken") throw appearedError(file)
    throw writeFailure(error, file)
  }
}
