import { randomBytes } from "node:crypto"
import { basename, join, posix } from "node:path"
import { throwIfAborted } from "../abort"
import { isAbortError, isToolError } from "../errors"
import { leftOut, type Desk } from "../layout/desk"
import { fromDesk, isBoxName, RECORD_FILE, trashNames } from "../moves/box"
import { realDisk, type Disk } from "../moves/disk"
import { whyOf } from "../moves/failures"
import { lookAt } from "../moves/identity"
import { withTrashes } from "../moves/lock"
import { calledSo, recordName } from "../records/names"
import { eraseBox, realEraseDisk, type EraseDisk } from "./erase"
import { emptyingName, isAsideInTrash, isEmptyingName } from "./names"
import { isStillHome, peopleHome, trashHomes, type TrashHome, type TrashScope } from "./places"
import { isOldEnough, readShown, walkBox, type ShownBox } from "./shown"
import { judgeBox, judgeStray, noneUntold, noteUntold, withClosed, type Untold } from "./untold"

export type EmptyScope = TrashScope & {
  olderThan?: number
  /** The one record of a person whose versions are meant; no other trash is looked at then. */
  person?: string
}

export type HomeBoxes = { home: TrashHome; boxes: ShownBox[] }

/** What a run would delete, by home, and what it leaves alone. */
export type Doomed = {
  homes: HomeBoxes[]
  /** Paths of what lies in a trash and nobody knows what it is. */
  unknown: string[]
  /** Paths of the boxes of which not all can be read. */
  unread: string[]
  /** Trashes and areas that cannot be listed. */
  unlisted: string[]
  /** Where the caller's settings left something out, and a trash in which they keep something from being named. */
  closed: string[]
  /** What of the trash of the records of people is not taken: numbers alone, since a name there can be a person's. */
  people?: { trash: string; unknown: number; unread: number }
}

/** A box that stayed. Of `people`, `entry` and `from` are told nobody. */
export type Stayed = { entry: string; from: string; why: string; people?: true }

export type Emptied = { items: number; bytes: number; stayed: Stayed[]; notBegun: number; interrupted: boolean }

export type EmptyOptions = {
  signal?: AbortSignal
  disk?: Disk
  eraseDisk?: EraseDisk
  /** Told before the items of each home go. */
  onHome?: (home: TrashHome, items: number) => void
}

/** Why a box that was claimed stays; `untouched` where nothing of it is deleted. */
type Stays = { why: string; untouched: boolean; interrupted?: boolean }

const CHANGED = "changed since it was shown"
const INTERRUPTED = "interrupted"
/** How many letters of a box's name are random. */
const BOX_RANDOM_LENGTH = 6

/**
 * The names in a home's trash, none where there is no trash. `"unlisted"` also
 * where something is mounted at the trash, since that can be the trash of a
 * place that the caller does not see.
 */
async function namesInTrash(
  disk: Disk,
  { at, trash }: TrashHome,
  mounts: ReadonlySet<string>,
): Promise<string[] | "unlisted"> {
  try {
    const home = await lookAt(disk, at)
    const held = home && (await lookAt(disk, trash.at))
    if (home === undefined || held === undefined) return home && home.kind !== "folder" ? "unlisted" : []
    if (home.kind !== "folder" || held.kind !== "folder" || mounts.has(trash.at)) return "unlisted"
    if ((await disk.lstat(at)).dev !== (await disk.lstat(trash.at)).dev) return "unlisted"
    return (await disk.readdir(trash.at)).sort()
  } catch {
    return "unlisted"
  }
}

/** Whether what lies in a trash under a name that is no box's needs no word, or is gone by now, as a lock can be. */
async function isAside(disk: Disk, at: string, names: ReadonlySet<string>): Promise<boolean> {
  const look = await lookAt(disk, at)
  return look === undefined || isAsideInTrash(basename(at), look.kind === "file", names)
}

/** What lies in one trash: the boxes that would be deleted, and what is left alone. */
type Sorted = { boxes: ShownBox[]; unknown: string[]; unread: string[]; untold: Untold }

/** What the caller's settings keep from being shown: areas, and trashes that hold something nobody can place. */
type Withheld = { areas: Set<string>; trashes: string[] }

/** The boxes whose way back is the place of the record of this name, in whatever state they are. */
function boxesOfRecord(home: TrashHome, boxes: readonly ShownBox[], person: string): ShownBox[] {
  const placed = boxes.flatMap((box) => {
    const owner = recordName(posix.relative(home.path, box.from))
    return owner === undefined ? [] : [{ person: owner, box }]
  })
  return calledSo(placed, person).map(({ box }) => box)
}

/** Sorts what lies in one trash, or `"unlisted"` where it is not to be gone into. */
async function sortTrash(
  disk: Disk,
  home: TrashHome,
  scope: EmptyScope,
  mounts: ReadonlySet<string>,
  signal?: AbortSignal,
): Promise<Sorted | "unlisted"> {
  const names = await namesInTrash(disk, home, mounts)
  if (names === "unlisted") return names
  const untold = noneUntold()
  const sorted: Sorted = { boxes: [], unknown: [], unread: [], untold }
  const readable: ShownBox[] = []
  const all = new Set(names)
  const counts = trashNames(disk, home.trash)
  const now = Date.now()
  for (const name of names) {
    throwIfAborted(signal)
    const isBox = isBoxName(name) || isEmptyingName(name)
    if (!isBox && (await isAside(disk, join(home.trash.at, name), all))) continue
    const verdict = isBox ? await judgeBox(disk, home, name, signal) : judgeStray(home)
    if (!noteUntold(untold, verdict)) continue
    const reading = isBox
      ? await readShown(disk, home, name, counts, signal).catch((error: unknown) => {
          if (isAbortError(error)) throw error
          return undefined
        })
      : undefined
    if (reading === "gone") continue
    if (reading === undefined) sorted.unknown.push(`${home.trash.path}/${name}`)
    else if (reading === "unread") sorted.unread.push(`${home.trash.path}/${name}`)
    else readable.push(reading)
  }
  // Before the age, so that whether a record is spelled as given does not depend on it.
  const meant = scope.person === undefined ? readable : boxesOfRecord(home, readable, scope.person)
  return { ...sorted, boxes: meant.filter((box) => isOldEnough(box, scope.olderThan, now)) }
}

/**
 * Takes in what lies in one trash, where its home is the one that was let in
 * both before the trash is listed and after its last box is read. Else nothing
 * that was read there is shown or told.
 */
async function readTrash(
  disk: Disk,
  home: TrashHome,
  scope: EmptyScope,
  { doomed, withheld }: { doomed: Doomed; withheld: Withheld },
  mounts: ReadonlySet<string>,
  signal?: AbortSignal,
) {
  const sort = async () =>
    sortTrash(disk, home, scope, mounts, signal).catch((error: unknown) => {
      // A message of the system holds a path, and a name in this trash can be that of a person.
      if (!home.people || isAbortError(error)) throw error
      return "unlisted" as const
    })
  const sorted = (await isStillHome(home)) ? await sort() : "unlisted"
  if (sorted === "unlisted" || !(await isStillHome(home))) {
    doomed.unlisted.push(home.trash.path)
    return
  }
  const { boxes, unknown, unread, untold } = sorted
  for (const area of untold.closed) withheld.areas.add(area)
  if (untold.veiled) withheld.trashes.push(home.trash.path)
  if (boxes.length > 0) doomed.homes.push({ home, boxes })
  if (!home.people) {
    for (const path of unknown) doomed.unknown.push(path)
    for (const path of unread) doomed.unread.push(path)
  } else if (unknown.length > 0 || unread.length > 0) {
    doomed.people = { trash: home.trash.path, unknown: unknown.length, unread: unread.length }
  }
}

/**
 * The homes that a run looks through, and what it says of the records of people
 * where the caller's settings keep them out. `places` are those of the inbox
 * and the drafts that it can name as closed.
 */
async function reachedHomes(desk: Desk, scope: EmptyScope, signal?: AbortSignal) {
  // The records of people belong to no project, and whoever empties all may still not see them.
  const people = scope.project === undefined && !scope.noProject ? peopleHome(desk) : undefined
  const shown = people && desk.sight.restricted ? [people] : []
  const closedPeople = people && !desk.sight.restricted ? [people.path] : []
  if (scope.person !== undefined) return { homes: shown, areas: [], places: [], closedPeople }
  const { homes, areas } = await trashHomes(desk, scope, signal)
  return { homes: [...homes, ...shown], areas, places: undefined, closedPeople }
}

/** Everything that emptying would delete, as it lies there now and as far as the caller sees it; nothing is changed. */
export async function findDoomed(
  desk: Desk,
  scope: EmptyScope,
  { signal, disk = realDisk, eraseDisk = realEraseDisk }: EmptyOptions = {},
): Promise<Doomed> {
  const { homes, areas, places, closedPeople } = await reachedHomes(desk, scope, signal)
  const doomed: Doomed = {
    homes: [],
    unknown: [],
    unread: [],
    unlisted: areas.filter(({ unreadable }) => unreadable).map(({ area }) => area.name),
    closed: [],
  }
  const withheld: Withheld = { areas: new Set(), trashes: [] }
  const mounts = eraseDisk.mountPoints()
  for (const home of homes) await readTrash(disk, home, scope, { doomed, withheld }, mounts, signal)
  if (scope.project === undefined) {
    const left = leftOut(desk, withClosed(areas, withheld.areas), places)
    doomed.closed = [...left, ...withheld.trashes, ...closedPeople]
  }
  return doomed
}

/**
 * Under the lock, renames the folder that was shown to a name that no tool
 * reaches, and gives that place; `undefined` where it is gone or another.
 */
function claim(disk: Disk, { box, seen }: ShownBox): Promise<string | undefined> {
  return withTrashes(disk, [box.trash], async () => {
    const folder = await lookAt(disk, box.at)
    if (folder?.kind !== "folder" || folder.id !== seen.id) return undefined
    const away = join(box.trash.at, emptyingName())
    // A rename replaces an empty folder, so the name has to be free.
    if (await lookAt(disk, away)) return undefined
    await disk.rename(box.at, away)
    return away
  })
}

/**
 * Gives a box of which nothing is deleted its name back, or another one of the
 * same moment where that is taken, and gives where it lies. What an earlier run
 * had begun is not whole and keeps its new name.
 */
async function giveNameBack(disk: Disk, { box, interrupted }: ShownBox, away: string): Promise<string> {
  if (interrupted) return away
  return withTrashes(disk, [box.trash], async () => {
    const random = randomBytes(BOX_RANDOM_LENGTH / 2).toString("hex")
    const other = join(box.trash.at, `${basename(box.at).slice(0, -BOX_RANDOM_LENGTH)}${random}`)
    const at = (await lookAt(disk, box.at)) === undefined ? box.at : other
    await disk.rename(away, at)
    return at
  })
}

/**
 * Deletes a claimed box where one more walk, which no lock is held for, finds
 * what was shown.
 */
async function deleteClaimed(
  shown: ShownBox,
  away: string,
  { signal, eraseDisk }: EmptyOptions,
  namesInside: boolean,
): Promise<Stays | undefined> {
  try {
    const compared = new Map<string, string>()
    const now = await walkBox(away, { signal, compared })
    if (now === undefined || now.unread || now.digest !== shown.seen.digest) return { why: CHANGED, untouched: true }
    const options = { compared, disk: eraseDisk, signal, leftover: shown.file }
    const kept = await eraseBox({ at: away, id: shown.seen.id }, RECORD_FILE, options)
    if (kept === undefined) return undefined
    const { path, why, untouched, interrupted } = kept
    return { why: path === "" || !namesInside ? why : `${path}: ${why}`, untouched, interrupted }
  } catch (error) {
    // Only the walk throws, before anything is deleted.
    if (isAbortError(error)) return { why: INTERRUPTED, untouched: true, interrupted: true }
    return { why: whyOf(error), untouched: true }
  }
}

/**
 * Deletes what was shown, one box at a time, and nothing else. One that fails
 * stays and the next one goes on; an interrupt ends the run between two
 * entries.
 */
export async function emptyTrash({ homes }: Doomed, options: EmptyOptions = {}): Promise<Emptied> {
  const { signal, disk = realDisk, onHome } = options
  const done: Emptied = { items: 0, bytes: 0, stayed: [], notBegun: 0, interrupted: false }
  for (const { home, boxes } of homes) {
    // A leftover goes while the box that holds its file is still there, and would else be the only name of it.
    const ordered = [...boxes].sort((a, b) => Number(b.state === "leftover") - Number(a.state === "leftover"))
    if (!done.interrupted) onHome?.(home, ordered.length)
    const whose = home.people && { people: home.people }
    for (const shown of ordered) {
      done.interrupted ||= signal?.aborted === true
      if (done.interrupted) {
        done.notBegun += 1
        continue
      }
      const { entry, from, state, bytes } = shown
      try {
        const away = await claim(disk, shown)
        if (away === undefined) {
          done.stayed.push({ entry, from, why: CHANGED, ...whose })
          continue
        }
        const stays = await deleteClaimed(shown, away, options, !home.people)
        if (stays === undefined) {
          done.items += 1
          done.bytes += state === "item" ? bytes : 0
          continue
        }
        const now = stays.untouched ? await giveNameBack(disk, shown, away).catch(() => away) : away
        done.interrupted = stays.interrupted === true
        done.stayed.push({ entry: fromDesk(home.trash, now), from, why: stays.why, ...whose })
      } catch (error) {
        done.stayed.push({ entry, from, why: isToolError(error) ? error.message : whyOf(error), ...whose })
      }
    }
  }
  return done
}
