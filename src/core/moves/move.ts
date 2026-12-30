import { basename, dirname } from "node:path"
import { isToolError } from "../errors"
import { isGone } from "../layout/folders"
import {
  dropBox,
  itemIn,
  newBox,
  returnedPlace,
  secondIn,
  type Box,
  type BoxRecord,
  type NewRecord,
  type TrashPlace,
} from "./box"
import type { Disk } from "./disk"
import { explain, otherVolumeError, staleError, takenError, told } from "./failures"
import { hasFurtherNames, isAsFound, isSame, isUnchanged, lookAt, type Identity, type Look } from "./identity"
import { withTrashes } from "./lock"
import {
  explained,
  failedBack,
  giveBack,
  giveBackItem,
  giveUp,
  leftBehind,
  lie,
  nameAnew,
  putBack,
  putBackItem,
  release,
  startJob,
  stepped,
  takeBack,
  type Job,
  type MoveResult,
} from "./names"

export type { MoveResult }

/** An item as the check found it, and where it lies on the disk. */
export type Item = { at: string; found: Identity }

/** What the caller measured of an item for its record; `from` is its way from the place the trash belongs to. */
export type Facts = Pick<BoxRecord, "from" | "bytes" | "files">

/** `entry` is the box that holds the discarded item, from the desk's root. */
export type Discarded = MoveResult & { entry: string }

/**
 * Runs a move under the locks of the trashes it changes. `at` is the item that
 * the move is about, which a failure is told by.
 */
async function run<T>(job: Job, at: string, trashes: TrashPlace[], move: () => Promise<T>): Promise<T> {
  // What is left behind is looked at while the locks are still held.
  const locked = () =>
    move().catch(async (error) => {
      throw told(error, job.shown(at), await leftBehind(job))
    })
  return withTrashes(job.disk, trashes, locked).catch((error) => {
    throw isToolError(error) ? error : told(error, job.shown(at), { lies: [], errors: [] })
  })
}

async function unchanged(job: Job, { at, found }: Item): Promise<Look> {
  const look = await lookAt(job.disk, at)
  if (look === undefined || !isUnchanged(look, found)) throw staleError(job.shown(at))
  return look
}

async function boxFor(job: Job, trash: TrashPlace, record: NewRecord): Promise<Box> {
  try {
    return await newBox(job.disk, trash, record)
  } catch (error) {
    throw await explain(job.disk, job.shown, error, { item: trash.at })
  }
}

/** For the steps that would not refuse it themselves: a link is made anew on any volume. */
async function requireOneVolume(job: Job, at: string, folders: string[]): Promise<void> {
  const volumeOf = async (path: string) => {
    const look = await lookAt(job.disk, path)
    if (look === undefined) throw staleError(job.shown(path))
    return look.id.slice(0, look.id.indexOf(":"))
  }
  // Folders are compared with a folder: some file systems give a file another device number than the folder it is in.
  const own = await volumeOf(dirname(at))
  for (const folder of folders) {
    if ((await volumeOf(folder)) !== own) throw otherVolumeError(job.shown(at))
  }
}

/** A further name of a newer file that another program saved under the old name of a discard. */
type Newer = { at: string; slot: string; second: string; item: Identity; arrived: Look }

/**
 * The newer file goes back to its name, or into a box of its own where that is
 * taken once more, and the discarded item takes its place in its box.
 */
async function keepItem(job: Job, newer: Newer, box: Box, facts: Facts): Promise<MoveResult> {
  const { at, slot, second, item, arrived } = newer
  const { outcome, leftAt } = await putBackItem(job, box, slot, at, arrived)
  if (outcome === "both") {
    lie(job, at, leftAt, arrived)
    lie(job, at, second, item)
    throw staleError(job.shown(at))
  }
  let newerAt = outcome === "back" ? at : leftAt
  try {
    if (outcome === "kept") {
      const own = await boxFor(job, box.trash, {
        from: facts.from,
        kind: arrived.kind,
        bytes: Number(arrived.size ?? 0),
        files: arrived.kind === "folder" ? 0 : 1,
        reason: "given_up",
      })
      const moving = async () => {
        const moved = await returnedPlace(job.disk, own, basename(at))
        await stepped(job, job.disk.rename(leftAt, moved), { made: moved, of: at })
        return moved
      }
      newerAt = await moving().catch(async (error) => {
        await dropBox(job.disk, own)
        throw await explain(job.disk, job.shown, error, { item: leftAt })
      })
    }
    // The item takes its place by a further name, which replaces nothing that has come to lie there.
    const held = await lookAt(job.disk, second)
    if (held === undefined || (await putBack(job, second, slot, held)) === "kept") throw staleError(job.shown(at))
  } catch (error) {
    if (newerAt !== at) lie(job, at, newerAt, arrived)
    lie(job, at, second, item)
    throw error
  }
  return { newer: job.shown(newerAt) }
}

async function discardFile(job: Job, { at, found }: Item, box: Box, facts: Facts): Promise<MoveResult> {
  const { disk } = job
  const second = secondIn(box)
  const slot = itemIn(box, basename(at))
  // Before anything leaves its place: only a hard link tells whether the volume makes one.
  const linked = stepped(job, disk.link(at, second), { made: second, of: at })
  await explained(job, { item: at, linking: true }, linked)
  try {
    if (!isAsFound(await lookAt(disk, second), found)) throw staleError(job.shown(at))
    try {
      await stepped(job, disk.rename(at, slot), { made: slot, of: at })
    } catch (error) {
      // `ENOENT` can also be of a folder of the box that went away, with the old name still there.
      if (!isGone(error) || (await lookAt(disk, at))) throw await explain(disk, job.shown, error, { item: at })
      // The name went away. Where no other is left, the further name is all there is of the item.
      if ((await lookAt(disk, second))?.links !== 1n) throw staleError(job.shown(at))
      await explained(job, { item: at }, stepped(job, disk.rename(second, slot), { made: slot, of: at }))
      return {}
    }
  } catch (error) {
    await release(job, second, [at], at)
    throw error
  }
  let arrived: Look | undefined
  try {
    arrived = await lookAt(disk, slot)
    if (arrived === undefined) throw staleError(job.shown(at))
  } catch (error) {
    await giveBackItem(job, box, slot, at)
    await release(job, second, [at, slot], at)
    throw error
  }
  if (!isSame(arrived, found)) return keepItem(job, { at, slot, second, item: found, arrived }, box, facts)
  await release(job, second, [slot], at)
  return {}
}

/** A folder or a link, which gets no further name: it is renamed, and what arrived is looked at. */
async function discardWhole(job: Job, { at, found }: Item, box: Box): Promise<MoveResult> {
  const slot = itemIn(box, basename(at))
  await explained(job, { item: at }, stepped(job, job.disk.rename(at, slot), { made: slot, of: at }))
  let arrived: Look | undefined
  try {
    arrived = await lookAt(job.disk, slot)
  } catch (error) {
    await giveBackItem(job, box, slot, at)
    throw error
  }
  if (arrived && isSame(arrived, found)) return {}
  if (arrived) {
    const { outcome, leftAt } = await putBackItem(job, box, slot, at, arrived)
    if (outcome !== "back") lie(job, at, leftAt, arrived)
  }
  throw staleError(job.shown(at))
}

/** Moves an item into the trash of the place it lies in. */
export async function discard(disk: Disk, item: Item, trash: TrashPlace, facts: Facts): Promise<Discarded> {
  const job = startJob(disk, trash)
  const { kind } = item.found
  return run(job, item.at, [trash], async () => {
    const box = await boxFor(job, trash, { ...facts, kind, reason: "discarded" })
    try {
      await unchanged(job, item)
      const result = await (hasFurtherNames(kind) ? discardFile(job, item, box, facts) : discardWhole(job, item, box))
      return { ...result, entry: job.shown(box.at) }
    } catch (error) {
      await dropBox(disk, box)
      throw error
    }
  })
}

/**
 * Renames a folder to a name that a look has found free. Where the look after
 * it fails, the folder goes back; what arrived is for the caller to judge.
 */
async function renameFolder(job: Job, { at, found }: Item, to: string): Promise<Look | undefined> {
  const { disk } = job
  if (await lookAt(disk, to)) throw takenError(job.shown(to))
  await explained(job, { item: at, to }, stepped(job, disk.rename(at, to), { made: to, of: at, holding: found }))
  try {
    return await lookAt(disk, to)
  } catch (error) {
    try {
      const again = await lookAt(disk, to)
      if (again && isSame(again, found)) {
        if ((await putBack(job, to, at, again)) !== "back") lie(job, at, to, found)
      } else if (again) lie(job, at, to, again)
    } catch (failed) {
      failedBack(job, to, failed)
      lie(job, at, to, found)
    }
    throw error
  }
}

/** The box that a file or a link goes back through, made or chosen when one is needed. */
type Through = (arrived: Look) => Promise<Box>

/** What a rename brought to `to` in the item's stead goes back to where it was taken from. */
async function sendBack(job: Job, to: string, at: string, arrived: Look, through: Through): Promise<void> {
  if (arrived.kind === "folder") {
    if ((await putBack(job, to, at, arrived)) !== "back") lie(job, at, to, arrived)
    return
  }
  // A file or a link gets its name back by a way that replaces nothing, so it gives up the other one from a box.
  let box: Box | undefined
  try {
    box = await through(arrived)
    const slot = await returnedPlace(job.disk, box, basename(at))
    await stepped(job, job.disk.rename(to, slot), { made: slot, of: to })
    await giveBack(job, slot, at)
  } catch (error) {
    failedBack(job, to, error)
    lie(job, at, to, arrived)
  } finally {
    if (box) await dropBox(job.disk, box)
  }
}

/** Renames a folder. False where something else lay there by then, which has been sent back. */
async function moveFolder(job: Job, item: Item, to: string, through: Through): Promise<boolean> {
  const arrived = await renameFolder(job, item, to)
  if (arrived && isSame(arrived, item.found)) return true
  if (arrived) await sendBack(job, to, item.at, arrived, through)
  return false
}

async function relocateFolder(job: Job, item: Item, to: string, trash: TrashPlace, facts: Facts): Promise<MoveResult> {
  await unchanged(job, item)
  const moved = await moveFolder(job, item, to, ({ kind, size }) =>
    boxFor(job, trash, { from: facts.from, kind, bytes: Number(size ?? 0), files: 1, reason: "given_up" }),
  )
  if (!moved) throw staleError(job.shown(item.at))
  return {}
}

/** A file or a link gets its new name first, and then gives up the old one by way of the trash. */
async function relocateName(job: Job, item: Item, to: string, box: Box): Promise<MoveResult> {
  const { at, found } = item
  await requireOneVolume(job, at, found.kind === "link" ? [box.at, dirname(to)] : [box.at])
  const seen = await unchanged(job, item)
  const made = await nameAnew(job, { from: at, to, seen, box })
  try {
    const slot = await returnedPlace(job.disk, box, basename(at))
    return await giveUp(job, { at, item: found, keeper: to, slot })
  } catch (error) {
    if (made) await takeBack(job, { name: to, made: found, box, back: at })
    throw error
  }
}

/**
 * Moves an item to a name that was found free; `trash` is that of the place
 * where it lies, `trashOfTo` that of the place it moves to, whose restores must
 * not meet the new name before the move has ended.
 */
export async function relocate(
  disk: Disk,
  item: Item,
  to: string,
  trash: TrashPlace,
  facts: Facts,
  trashOfTo: TrashPlace,
): Promise<MoveResult> {
  const job = startJob(disk, trash)
  const { kind } = item.found
  return run(job, item.at, [trash, trashOfTo], async () => {
    if (kind === "folder") return relocateFolder(job, item, to, trash, facts)
    const box = await boxFor(job, trash, { ...facts, kind, reason: "given_up" })
    try {
      return await relocateName(job, item, to, box)
    } finally {
      await dropBox(disk, box)
    }
  })
}
