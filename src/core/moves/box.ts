import { randomInt } from "node:crypto"
import type { FileHandle } from "node:fs/promises"
import { basename, dirname, join, posix, relative, sep } from "node:path"
import { z } from "zod"
import { isAbortError } from "../errors"
import { hasSystemCode } from "../grant/store"
import { ITEM_KINDS } from "../items/kind"
import { isoTime } from "../items/view"
import { isSystemFile } from "../items/walk"
import { readAtMost } from "../layout/file"
import { folderId, OWNER_FOLDER_MODE } from "../layout/folders"
import { READ_FLAGS, type Disk } from "./disk"
import { crowdedError, outOfReachError } from "./failures"
import { hasFurtherNames, holds, lookAt, type Look } from "./identity"

/** The trash of one place: its path from the desk's root, its folder on the disk, and whether it is its owner's alone. */
export type TrashPlace = { path: string; at: string; closed: boolean }

/** A folder of its own in a trash; `at` is it on the disk. */
export type Box = { trash: TrashPlace; at: string }

const RECORD_VERSION = 1
/** Whether an entry was discarded, replaced by a move or given up by one. */
const RECORD_REASONS = ["discarded", "replaced", "given_up"] as const
const MAX_RECORD_BYTES = 64 * 1024
/** No move leaves a folder of a box with more entries, so one that has them is not looked through. */
const MAX_FOLDER_ENTRIES = 64

/** The file of a box that says what lies in it. */
export const RECORD_FILE = "record.json"
const ITEM_FOLDER = "item"
/** What macOS puts before a name for the file it keeps beside an entry on a volume without extended attributes. */
const COMPANION_PREFIX = "._"
/** The further name that a file gets before anything leaves its place. */
const SECOND_NAME = "second"
/** A folder `returned-<random>` is made for each name that is renamed once more in a box, to be checked there. */
const RETURNED_NAME = "returned"
const RETURNED_PATTERN = new RegExp(`^${RETURNED_NAME}-[a-z0-9]{6}$`)
/** Git would else commit what was discarded in a project that lies under it. */
export const IGNORE_FILE = ".gitignore"
const IGNORE_ALL = "*\n"
/** The lock of a trash. The file by which one call removes the lock of a token is called after both. */
export const LOCK_FILE = ".lock"
const LOCK_PATTERN = /^\.lock(\.[0-9a-f]*)?$/

const NAME_LETTERS = "abcdefghijklmnopqrstuvwxyz0123456789"
const NAME_RANDOM_LENGTH = 6
const BOX_NAME = new RegExp(`^\\d{8}T\\d{6}-[${NAME_LETTERS}]{${NAME_RANDOM_LENGTH}}$`)
/** How often another name is tried for a box before the failure is passed on. */
const NAME_ATTEMPTS = 8

const recordSchema = z.object({
  version: z.literal(RECORD_VERSION),
  from: z.string(),
  kind: z.enum(ITEM_KINDS),
  bytes: z.number().int().min(0),
  files: z.number().int().min(0),
  discarded: z.string(),
  reason: z.enum(RECORD_REASONS),
})

export type BoxRecord = z.infer<typeof recordSchema>

/** What a move says of an entry it makes; the rest of the record is the box's own. */
export type NewRecord = Omit<BoxRecord, "version" | "discarded">

export function itemIn(box: Box, name: string): string {
  return join(box.at, ITEM_FOLDER, name)
}

export function secondIn(box: Box): string {
  return join(box.at, SECOND_NAME)
}

/**
 * Whether a name may be relied on: a place of the desk, or an item's name under
 * `item` of a box, neither of which is ever removed where it lies. The further
 * name and a `returned` copy of a box may not, since the call that made one
 * removes it without a rename.
 */
export function isHolder(box: Box, path: string): boolean {
  return !path.startsWith(`${box.at}${sep}`) || dirname(path) === join(box.at, ITEM_FOLDER)
}

/** A path on the disk as the desk names it, found by way of a trash, of which both are known. */
export function fromDesk({ path, at }: TrashPlace, onDisk: string): string {
  return posix.join(path, ...relative(at, onDisk).split(sep))
}

function ignoreTaken(error: unknown): void {
  if (!hasSystemCode(error, "EEXIST")) throw error
}

/** Makes the trash's folder where it is missing, but never the folder it lies in. */
export async function readyTrash(disk: Disk, place: TrashPlace): Promise<void> {
  let look = await lookAt(disk, place.at)
  if (look === undefined) {
    await disk.mkdir(place.at, place.closed ? OWNER_FOLDER_MODE : undefined).catch(ignoreTaken)
    look = await lookAt(disk, place.at)
  }
  if (look?.kind !== "folder") throw outOfReachError(place.path)
  await disk.writeNew(join(place.at, IGNORE_FILE), IGNORE_ALL).catch(ignoreTaken)
}

function randomName(): string {
  return Array.from({ length: NAME_RANDOM_LENGTH }, () => NAME_LETTERS[randomInt(NAME_LETTERS.length)]).join("")
}

/** `<YYYYMMDD>T<hhmmss>-<random>` by the machine's own clock. */
function boxName(): string {
  const stamp = isoTime(Date.now()).slice(0, "YYYY-MM-DDThh:mm:ss".length).replace(/[-:]/g, "")
  return `${stamp}-${randomName()}`
}

/** Whether a name in a trash is that of a file by which calls take turns, which is no entry. */
export function isLockName(name: string): boolean {
  return LOCK_PATTERN.test(name)
}

/** Whether a name in a trash has the form of a box's, which nothing else there has. */
export function isBoxName(name: string): boolean {
  return BOX_NAME.test(name)
}

/** A folder of a name that nothing had, so that it is this call's own. */
async function makeFolder(disk: Disk, parent: string, name: () => string): Promise<string> {
  for (let attempt = 1; ; attempt += 1) {
    const at = join(parent, name())
    try {
      await disk.mkdir(at)
      return at
    } catch (error) {
      if (attempt === NAME_ATTEMPTS || !hasSystemCode(error, "EEXIST")) throw error
    }
  }
}

/** A name in a folder of the box made for it, so that a rename to it replaces nothing. */
export async function returnedPlace(disk: Disk, box: Box, name: string): Promise<string> {
  return join(await makeFolder(disk, box.at, () => `${RETURNED_NAME}-${randomName()}`), name)
}

/**
 * A new box with its record, which is written before anything can lie in it.
 * Where it cannot be made whole, only what was made here is taken away.
 */
export async function newBox(disk: Disk, place: TrashPlace, record: NewRecord): Promise<Box> {
  const box = { trash: place, at: await makeFolder(disk, place.at, boxName) }
  const file = join(box.at, RECORD_FILE)
  const whole: BoxRecord = { version: RECORD_VERSION, ...record, discarded: isoTime(Date.now()) }
  let written = false
  try {
    await disk.writeNew(file, `${JSON.stringify(whole, null, 2)}\n`)
    written = true
    await disk.mkdir(join(box.at, ITEM_FOLDER))
  } catch (error) {
    if (written) await disk.unlink(file).catch(() => {})
    await disk.rmdir(box.at).catch(() => {})
    throw error
  }
  return box
}

/** For `rmdir` and `unlink`: only what is not there at all; a file where a folder was is somebody's. */
function ignoreMissing(error: unknown): void {
  if (!hasSystemCode(error, "ENOENT")) throw error
}

/**
 * Whether a name is that of the file that macOS keeps beside the entry of one
 * of these names, on a volume without extended attributes, and takes away with
 * it. The name alone does not tell: only a regular file is one, and a folder or
 * a link of such a name can hold what a person put there.
 */
export function isCompanion(name: string, names: ReadonlySet<string>): boolean {
  return name.startsWith(COMPANION_PREFIX) && names.has(name.slice(COMPANION_PREFIX.length))
}

/** Whether a box makes an entry of this name in itself, one that is there or not by now. */
function isMadeByBox(name: string): boolean {
  return name === RECORD_FILE || name === ITEM_FOLDER || name === SECOND_NAME || RETURNED_PATTERN.test(name)
}

/** What a companion can stand beside at the top of a box: what lies there, and what the box makes. */
function besideIn(entries: string[]): ReadonlySet<string> {
  return new Set([...entries, ...entries.map((name) => name.slice(COMPANION_PREFIX.length)).filter(isMadeByBox)])
}

/** Whether a box holds its record and these folders of its own, and nothing else that counts. */
async function holdsOnly(disk: Disk, box: Box, entries: string[], folders: string[]): Promise<boolean> {
  const beside = besideIn(entries)
  for (const name of entries) {
    if (name === RECORD_FILE || folders.includes(name)) continue
    if (!isCompanion(name, beside)) return false
    // One that has gone by now holds nothing.
    const look = await lookAt(disk, join(box.at, name))
    if (look && look.kind !== "file") return false
  }
  return true
}

/**
 * Takes an emptied box away. A box that still holds anything keeps its record,
 * so that nothing lies in a trash without one: its folders go first, each of
 * which fails while it holds something, and the box is read again right before
 * its record goes. A box that stays does no harm, so a failure here is no
 * failure of the move.
 */
export async function dropBox(disk: Disk, box: Box): Promise<void> {
  try {
    const entries = await disk.readdir(box.at)
    const folders = entries.filter((name) => name === ITEM_FOLDER || RETURNED_PATTERN.test(name))
    if (!(await holdsOnly(disk, box, entries, folders))) return
    for (const name of folders) await disk.rmdir(join(box.at, name)).catch(ignoreMissing)
    if (!(await holdsOnly(disk, box, await disk.readdir(box.at), []))) return
    await disk.unlink(join(box.at, RECORD_FILE)).catch(ignoreMissing)
    await disk.rmdir(box.at)
  } catch {
    return
  }
}

/** A name in a box under which something lies. */
export type BoxName = { at: string; look: Look }

/** The names in a folder of a box, or `undefined` where there are more than any move leaves. */
async function fewIn(disk: Disk, folder: string): Promise<string[] | undefined> {
  const names = await disk.readdir(folder)
  return names.length > MAX_FOLDER_ENTRIES ? undefined : names
}

/**
 * The entries of a folder of a box, by name, without the companions of others
 * and what the system leaves there; `undefined` where there are too many to
 * look at. `own` is the name of the recorded item, which is counted even where
 * it is one that the system uses; `top` says that the folder is the box itself.
 */
async function entriesIn(
  disk: Disk,
  folder: string,
  { own, top }: { own?: string; top?: boolean },
): Promise<BoxName[] | undefined> {
  const names = await fewIn(disk, folder)
  if (names === undefined) return undefined
  const beside = top ? besideIn(names) : new Set(names)
  const found = []
  for (const name of [...names].sort()) {
    const at = join(folder, name)
    const look = await lookAt(disk, at)
    if (!look || (look.kind === "file" && isCompanion(name, beside))) continue
    if (name === own || !isSystemFile(name, look.kind === "file")) found.push({ at, look })
  }
  return found
}

/**
 * The names in a box that a move leaves beside its record: those under `item`
 * first, then those in the `returned` folders, then the further name. `strange`
 * says that something lies there that no move leaves.
 */
export async function namesIn(disk: Disk, box: Box, own?: string): Promise<{ names: BoxName[]; strange: boolean }> {
  let inItem: BoxName[] = []
  const returned: BoxName[] = []
  const second: BoxName[] = []
  const top = await entriesIn(disk, box.at, { top: true })
  let strange = top === undefined
  for (const entry of top ?? []) {
    const name = basename(entry.at)
    const isFolder = entry.look.kind === "folder"
    if (name === RECORD_FILE) continue
    if (isFolder && (name === ITEM_FOLDER || RETURNED_PATTERN.test(name))) {
      const inside = await entriesIn(disk, entry.at, { own })
      strange ||= inside === undefined
      if (name === ITEM_FOLDER) inItem = inside ?? []
      else returned.push(...(inside ?? []))
    } else if (name === SECOND_NAME && !isFolder) second.push(entry)
    else strange = true
  }
  return { names: [...inItem, ...returned, ...second], strange }
}

/**
 * What a box holds, wherever in it an interruption left it. A leftover is a
 * name of a file that is to be had elsewhere, outside the trash or as the item
 * of another box; what could be the only copy of something is an item, and
 * never a leftover or nothing.
 */
export type BoxContent =
  { state: "item" | "leftover"; at: string; look: Look } | { state: "empty" } | { state: "unclear" }

/** What a box holds as far as its own names tell: a leftover here is a file with a name outside the box. */
async function contentAlone(disk: Disk, box: Box, record: BoxRecord): Promise<BoxContent> {
  const folder = await lookAt(disk, box.at)
  if (folder === undefined) return { state: "empty" }
  if (folder.kind !== "folder") return { state: "unclear" }
  const { names, strange } = await namesIn(disk, box, basename(record.from))
  const [first] = names
  // A link that a move made anew is another link, told by its target alone.
  if (strange || !names.every(({ look }) => holds(look, first!.look))) return { state: "unclear" }
  if (first === undefined) return { state: "empty" }
  const { at, look } = first
  // A discarded or replaced file that lies under `item` may have been one name of several before.
  const inItem = join(box.at, ITEM_FOLDER)
  const setAside = record.reason === "given_up" || names.every((name) => dirname(name.at) !== inItem)
  const namedOutside = hasFurtherNames(look.kind) && look.links > BigInt(names.length)
  return { state: setAside && namedOutside ? "leftover" : "item", at, look }
}

/**
 * How many names of each file a box holds: every entry of the box and of its
 * folders, whatever it is called; none where there is no box. What cannot be
 * looked at, goes away in the middle of the count or is too much to look at
 * fails it, since a number that is too small would call the only copy a
 * leftover.
 */
async function filesIn(disk: Disk, box: Box): Promise<Map<string, bigint>> {
  const found = new Map<string, bigint>()
  // A link in the trash is no box, and is not followed.
  if ((await lookAt(disk, box.at))?.kind !== "folder") return found
  const listed = async (folder: string) => {
    const names = await fewIn(disk, folder)
    if (names === undefined) throw crowdedError(fromDesk(box.trash, folder))
    return names.map((name) => join(folder, name))
  }
  const count = async (at: string) => {
    const stats = await disk.lstat(at)
    found.set(folderId(stats), (found.get(folderId(stats)) ?? 0n) + 1n)
    return stats
  }
  for (const at of await listed(box.at)) {
    if (!(await count(at)).isDirectory()) continue
    for (const inner of await listed(at)) await count(inner)
  }
  return found
}

/** The boxes of a trash, those of them that could be counted, and how many names of a file each of these has. */
type Counts = { boxes: string[]; counted: Set<string>; byFile: Map<string, Map<string, bigint>> }

/** The counts of a trash, for a list that asks after many of its boxes; worked out when they are first asked for. */
export type TrashNames = () => Promise<Counts>

/** The names of the boxes of a trash; a lock is none, and can go while this looks. */
async function boxNames(disk: Disk, trash: TrashPlace): Promise<string[]> {
  const names = await disk.readdir(trash.at)
  return names
    .filter((name) => !isLockName(name))
    .sort()
    .reverse()
}

async function countAll(disk: Disk, trash: TrashPlace): Promise<Counts> {
  const counts: Counts = { boxes: await boxNames(disk, trash), counted: new Set(), byFile: new Map() }
  for (const name of counts.boxes) {
    // One that cannot be counted now is counted when it is asked for, as one that was made since.
    const files = await filesIn(disk, { trash, at: join(trash.at, name) }).catch(() => undefined)
    if (files === undefined) continue
    counts.counted.add(name)
    for (const [file, count] of files) {
      const boxes = counts.byFile.get(file) ?? new Map<string, bigint>()
      counts.byFile.set(file, boxes.set(name, count))
    }
  }
  return counts
}

export function trashNames(disk: Disk, trash: TrashPlace): TrashNames {
  let counts: Promise<Counts> | undefined
  return () => (counts ??= countAll(disk, trash))
}

/**
 * Whether a box that by itself holds a leftover is where the file counts as the
 * item after all: every name of the file lies in this trash, and no other box
 * holds it as the item, or holds a leftover of it too and sorts after this one,
 * as a later box does. The trash of another place is not looked at, so a file
 * whose names lie in two trashes stays a leftover in both.
 */
async function standsForFile(disk: Disk, box: Box, file: Look, trash?: TrashNames): Promise<boolean> {
  const counts = await trash?.()
  const countIn = async (other: Box) => {
    const name = basename(other.at)
    if (!counts?.counted.has(name)) return (await filesIn(disk, other)).get(file.id) ?? 0n
    return counts.byFile.get(file.id)?.get(name) ?? 0n
  }
  let found = await countIn(box)
  let outranked = false
  for (const name of counts?.boxes ?? (await boxNames(disk, box.trash))) {
    if (found >= file.links) break
    const other = { trash: box.trash, at: join(box.trash.at, name) }
    if (other.at === box.at) continue
    const held = await countIn(other)
    found += held
    if (held === 0n || outranked) continue
    const its = await readRecord(disk, other)
    const alone = its && (await contentAlone(disk, other, its))
    outranked = alone?.state === "item" || (alone?.state === "leftover" && name > basename(box.at))
  }
  return !outranked && found >= file.links
}

/**
 * With `trash`, the counts of the box's trash, asking after many boxes costs
 * less, and the answer is the same as without them as long as the trash does
 * not change in between. A list may show an old state for a moment; whoever
 * acts on it asks without counts, under the lock.
 */
export async function contentOf(disk: Disk, box: Box, record: BoxRecord, trash?: TrashNames): Promise<BoxContent> {
  const alone = await contentAlone(disk, box, record)
  if (alone.state !== "leftover" || !(await standsForFile(disk, box, alone.look, trash))) return alone
  return { ...alone, state: "item" }
}

/** The record of a box, or `undefined` where there is none that can be read. */
export async function readRecord(disk: Disk, box: Box, signal?: AbortSignal): Promise<BoxRecord | undefined> {
  let handle: FileHandle
  try {
    handle = await disk.open(join(box.at, RECORD_FILE), READ_FLAGS)
  } catch {
    return undefined
  }
  try {
    if (!(await handle.stat()).isFile()) return undefined
    const bytes = await readAtMost(handle, MAX_RECORD_BYTES + 1, signal)
    if (bytes.length > MAX_RECORD_BYTES) return undefined
    return recordSchema.safeParse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes))).data
  } catch (error) {
    if (isAbortError(error)) throw error
    return undefined
  } finally {
    await handle.close()
  }
}
