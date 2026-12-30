import { basename, join, posix, relative } from "node:path"
import { isAbortError } from "../errors"
import { daysSince } from "../items/fields"
import { leadsDown } from "../items/places"
import { measure, walkBudget, type Counted, type WalkLimits } from "../items/walk"
import { isDenied } from "../layout/folders"
import { contentOf, readRecord, type Box, type BoxContent, type BoxRecord, type TrashNames } from "../moves/box"
import type { Disk } from "../moves/disk"
import { lookAt } from "../moves/identity"
import { digester } from "../writes/look"
import { entryMark } from "./erase"
import { isEmptyingName, isRecorded } from "./names"
import type { TrashHome } from "./places"

/** A box as a person is shown it, with what it has to be still so that it is deleted. */
export type ShownBox = {
  box: Box
  /** From the desk's root. */
  entry: string
  /** Where its item lay, from the desk's root, as its record says. */
  from: string
  /** When it was let go. */
  time: number
  /** The size of the item as it lies there now, and the number of everything in it that is no folder. */
  bytes: number
  files: number
  state: "item" | "leftover" | "empty"
  replaced: boolean
  /** An earlier run had begun to delete it. */
  interrupted: boolean
  /** Something was written there after it was let go. */
  changed: boolean
  /** The `folderId` of the file of a leftover. */
  file?: string
  seen: { id: string; digest: string }
}

/**
 * What a box comes to: what is shown of it, `"unread"` where not all of it can
 * be seen, `"gone"` where its folder is not there any more, or nothing that is
 * known.
 */
export type Reading = ShownBox | "unread" | "gone" | undefined

/** A person reads what goes however long that takes, and can interrupt it. */
const NO_LIMITS: WalkLimits = { entries: Infinity, ms: Infinity }
/** How much newer than its record something in an item may be, since the two times are not taken at once. */
const CLOCK_SLACK_MS = 1000
/** How often a box is read where what is said of it does not agree, as while a call fills it. */
const READS = 3

/**
 * One walk over a box: a digest of every entry, which the times that a hard
 * link changes stay out of, and of what lies at `item` and below it the size,
 * the number of files and the newest time. `compared` is filled with the
 * `entryMark` of every entry, by its path in the box. `undefined` where the box
 * went.
 */
export async function walkBox(
  at: string,
  { item, signal, compared }: { item?: string; signal?: AbortSignal; compared?: Map<string, string> } = {},
) {
  const digests = digester()
  const sums = { bytes: 0, files: 0, newest: -Infinity }
  const onEntry = (entry: Counted) => {
    digests.add(entry)
    const { path, stats } = entry
    compared?.set(path, entryMark(stats))
    if (item === undefined || (path !== item && !path.startsWith(`${item}/`))) return
    // The time of a folder says little: a program that shows one leaves a file of its own there.
    if (stats.isDirectory()) return
    sums.bytes += Number(stats.size)
    sums.files += 1
    sums.newest = Math.max(sums.newest, Number(stats.mtimeMs))
  }
  const measured = await measure(at, walkBudget(NO_LIMITS), { signal, onEntry })
  return measured && { ...sums, digest: digests.result().content, unread: measured.unread.total > 0 }
}

/** Whether what lies in an item is no longer what its record was written of. */
function isWrittenSince(record: BoxRecord, time: number, walked: { bytes: number; files: number; newest: number }) {
  const { bytes, files, newest } = walked
  return bytes !== record.bytes || files !== record.files || newest > time + CLOCK_SLACK_MS
}

/** Whether two looks into a box say the same of what it holds. */
function isSameContent(before: BoxContent, after: BoxContent): boolean {
  if (before.state === "empty" || before.state === "unclear") return after.state === before.state
  if (after.state !== before.state) return false
  const { at, look } = after
  const { id, size, changed } = before.look
  return at === before.at && look.id === id && look.size === size && look.changed === changed
}

/**
 * One reading of a box: a look at its record and at what it holds, the walk, and
 * both looks again. `"unsettled"` where they differ, so that what the walk
 * counted may be of neither.
 */
async function readOnce(
  disk: Disk,
  home: TrashHome,
  name: string,
  names: TrashNames | undefined,
  signal: AbortSignal | undefined,
): Promise<Reading | "unsettled"> {
  const box: Box = { trash: home.trash, at: join(home.trash.at, name) }
  const folder = await lookAt(disk, box.at)
  if (folder?.kind !== "folder") return undefined
  const record = await readRecord(disk, box, signal)
  if (record === undefined || !leadsDown(record.from)) return undefined
  const time = Date.parse(record.discarded)
  if (Number.isNaN(time)) return undefined
  const content = await contentOf(disk, box, record, names)
  const at = content.state === "item" || content.state === "leftover" ? content.at : undefined
  const walked = await walkBox(box.at, { item: at && relative(box.at, at), signal })
  if (walked === undefined) return "unsettled"
  // What a folder keeps from being listed can change while nothing tells of it.
  if (walked.unread) return "unread"
  if (JSON.stringify(await readRecord(disk, box, signal)) !== JSON.stringify(record)) return "unsettled"
  if (!isSameContent(content, await contentOf(disk, box, record, names))) return "unsettled"
  if (content.state === "unclear") return undefined
  if (content.state !== "empty" && (content.look.kind !== record.kind || !isRecorded(box, content.at, record))) {
    return undefined
  }
  const { bytes, files, digest } = walked
  const interrupted = isEmptyingName(basename(box.at))
  return {
    box,
    entry: `${home.trash.path}/${name}`,
    from: posix.join(home.path, record.from),
    time,
    bytes,
    files,
    state: content.state,
    replaced: record.reason === "replaced",
    interrupted,
    changed: content.state === "item" && !interrupted && isWrittenSince(record, time, walked),
    ...(content.state === "leftover" && { file: content.look.id }),
    seen: { id: folder.id, digest },
  }
}

/** The first reading of a box that settles; nothing that is known where none of a few does. */
async function readSettled(
  disk: Disk,
  home: TrashHome,
  name: string,
  names: TrashNames,
  signal: AbortSignal | undefined,
): Promise<Reading> {
  for (let read = 1; read <= READS; read += 1) {
    try {
      // A later reading counts for itself: the counts of the trash were taken before what made it differ.
      const reading = await readOnce(disk, home, name, read === 1 ? names : undefined, signal)
      if (reading !== "unsettled") return reading
    } catch (error) {
      if (isDenied(error)) return "unread"
      throw error
    }
  }
  return undefined
}

/**
 * A box as it lies there now. A folder that an earlier run renamed is read as
 * any box is: its name proves nothing. One that keeps changing is nothing that
 * is known, and one that went while it was read is `"gone"`, however far the
 * reading came. `names` counts those of the whole trash, for what is shown
 * alone: what goes is decided anew.
 */
export async function readShown(
  disk: Disk,
  home: TrashHome,
  name: string,
  names: TrashNames,
  signal?: AbortSignal,
): Promise<Reading> {
  const isGone = async () => (await lookAt(disk, join(home.trash.at, name))) === undefined
  const reading = await readSettled(disk, home, name, names, signal).catch(async (error: unknown) => {
    if (isAbortError(error) || !(await isGone())) throw error
    return undefined
  })
  return reading ?? ((await isGone()) ? "gone" : undefined)
}

/** Whether a box was let go at least so many whole days ago; every one was where no days are given. */
export function isOldEnough({ time }: ShownBox, days: number | undefined, now: number): boolean {
  return days === undefined || daysSince(time, now) >= days
}
