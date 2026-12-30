import type { BigIntStats } from "node:fs"
import { lstat, readdir, readlink } from "node:fs/promises"
import { basename, dirname, isAbsolute, join, resolve } from "node:path"
import { performance } from "node:perf_hooks"
import { throwIfAborted } from "../abort"
import { folderId, isGone } from "../layout/folders"
import { compareNames, nameKey } from "../layout/names"
import { gitTieFinder, type GitTie } from "./git-ties"
import { isInstructions } from "./instructions"
import { kindOf, type ItemKind } from "./kind"
import { climbsOut, leadsInto } from "./move-breaks"

/** What one call may still look at. A call makes one and gives it to every walk, so that many small items cost no more than one large one. */
export type WalkBudget = { entries: number; readonly deadline: number }

export type WalkLimits = { entries: number; ms: number }

/** The limits of a read, as docs/conventions.md gives them: 500,000 entries and 30 seconds. */
export const READ_LIMITS: WalkLimits = { entries: 500_000, ms: 30_000 }

/** A budget whose time runs from now. */
export function walkBudget({ entries, ms }: WalkLimits): WalkBudget {
  return { entries, deadline: performance.now() + ms }
}

/** Whether a budget has nothing left to look with, be it entries or time. */
export function isSpent({ entries, deadline }: WalkBudget): boolean {
  return entries <= 0 || performance.now() >= deadline
}

/** Something met in an item, measured with everything in it. */
export type Met = {
  path: string
  level: number
  kind: ItemKind
  bytes: number
  files: number
  newest: number
  oldest: number
}

/** Paths a result names: the first ones by name, and how many there are. */
export type Named<T = string> = { total: number; items: T[] }

export type Measure = {
  kind: ItemKind
  bytes: number
  files: number
  newest: number
  oldest: number
  /** The links that a move of the item would break. */
  linksCut: Named
  gitTies: Named<GitTie>
  /** What harnesses take for instructions or settings. */
  instructions: Named
  unread: Named
  /** The walk stopped at its budget, so the numbers are too small. */
  ended: boolean
}

/** The name of an item and that of the folder it lies in, by which it is judged for instructions. */
export type Placed = { name: string; parent: string }

/** An entry that a walk counts: `path` in the item, "." for the item itself, and the text of a link's target. */
export type Counted = { path: string; stats: BigIntStats; target?: string }

/** How many entries of one folder are looked at at once. */
export const BATCH_SIZE = 64

/** The most paths of one kind that are named, as docs/conventions.md gives it. */
export const MAX_NAMED = 50

/** What the system leaves in a folder, in lower case: nobody put it there, so no walk counts it. */
const SYSTEM_FILES: ReadonlySet<string> = new Set([".ds_store", ".localized", "thumbs.db", "desktop.ini"])

/** What stands in a listed name for bytes that are no UTF-8. */
const REPLACEMENT_CHARACTER = "\uFFFD"

const NANOSECONDS_PER_MILLISECOND = 1_000_000n

type Span = { newest: number; oldest: number }

/** The times of files and of folders stay apart, since those of folders count only where no file is. */
type Totals = { bytes: number; files: number; fileTimes: Span; folderTimes: Span }

/** What `lstat` says, and for a link the text of its target. */
type Look = { stats: BigIntStats; target: string | undefined }

/** An entry of a folder: `at` on the disk, `path` in the item. */
type Entry = Look & { at: string; path: string; name: string; tie: GitTie | "unreadable" | undefined }

/** `listed` is set for a folder that is taken for instructions, or that lies in one: nothing in it is named again. */
type Folder = { at: string; path: string; name: string; mtime: number; listed: boolean }

type Walk = {
  /** The absolute paths the item is known by, each as its `nameKey`. */
  places: ReadonlySet<string>
  budget: WalkBudget
  signal: AbortSignal | undefined
  onMet: ((met: Met) => void) | undefined
  onEntry: ((entry: Counted) => void) | undefined
  tieOf: ReturnType<typeof gitTieFinder>
  found: Pick<Measure, "linksCut" | "gitTies" | "instructions" | "unread" | "ended">
}

function widen(span: Span, { newest, oldest }: Span): void {
  span.newest = Math.max(span.newest, newest)
  span.oldest = Math.min(span.oldest, oldest)
}

function folderTotals(mtime: number): Totals {
  const fileTimes = { newest: -Infinity, oldest: Infinity }
  return { bytes: 0, files: 0, fileTimes, folderTimes: { newest: mtime, oldest: mtime } }
}

/** When the content changed, in milliseconds with their fraction, as `lstat` gives it without `bigint`. */
function changedAt({ mtimeMs, mtimeNs }: BigIntStats): number {
  return Number(mtimeMs) + Number(mtimeNs % NANOSECONDS_PER_MILLISECOND) / Number(NANOSECONDS_PER_MILLISECOND)
}

function addFile(totals: Totals, stats: BigIntStats): void {
  const time = changedAt(stats)
  totals.bytes += Number(stats.size)
  totals.files += 1
  widen(totals.fileTimes, { newest: time, oldest: time })
}

function addTotals(totals: Totals, inner: Totals): void {
  totals.bytes += inner.bytes
  totals.files += inner.files
  widen(totals.fileTimes, inner.fileTimes)
  widen(totals.folderTimes, inner.folderTimes)
}

function sumUp({ bytes, files, fileTimes, folderTimes }: Totals) {
  const { newest, oldest } = files > 0 ? fileTimes : folderTimes
  return { bytes, files, newest, oldest }
}

function namedPath(item: string | GitTie): string {
  return typeof item === "string" ? item : item.path
}

/** Keeps the first `max` by an order, whatever order they come in: far more can come than are kept. */
export function keepFirst<T>(kept: T[], next: T, max: number, compare: (a: T, b: T) => number): void {
  if (kept.length === max && compare(next, kept[max - 1]!) >= 0) return
  let low = 0
  let high = kept.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (compare(next, kept[middle]!) < 0) high = middle
    else low = middle + 1
  }
  kept.splice(low, 0, next)
  if (kept.length > max) kept.pop()
}

const byNamedPath = (a: string | GitTie, b: string | GitTie) => compareNames(namedPath(a), namedPath(b))

/** Keeps the first `MAX_NAMED` by name and counts every one. */
function addNamed<T extends string | GitTie>(list: Named<T>, item: T): void {
  list.total += 1
  keepFirst(list.items, item, MAX_NAMED, byNamedPath)
}

/**
 * Whether a move of the item would break a link, judged by the text alone: what
 * a target leads to is not the item's to look at. `depth` is that of the folder
 * the link lies in, -1 where the link is the item.
 */
function isCut({ places }: Walk, target: string, depth: number): boolean {
  if (!isAbsolute(target)) return climbsOut(target, depth)
  return depth >= 0 && leadsInto(target, places)
}

/** How many of `wanted` entries the budget still allows; fewer than that ends the walk. */
function take({ budget, found }: Walk, wanted: number): number {
  const allowed = performance.now() < budget.deadline ? Math.min(wanted, budget.entries) : 0
  budget.entries -= allowed
  if (allowed < wanted) found.ended = true
  return allowed
}

async function lookAt(path: string): Promise<Look> {
  const stats = await lstat(path, { bigint: true })
  return { stats, target: stats.isSymbolicLink() ? await readlink(path) : undefined }
}

function tellEntry({ onEntry }: Walk, path: string, { stats, target }: Look): void {
  onEntry?.({ path, stats, ...(target !== undefined && { target }) })
}

/**
 * Whether what lies under a name is the system's. Only a regular file is: a
 * folder or a link of such a name is somebody's, and has to be seen.
 */
export function isSystemFile(name: string, isFile: boolean): boolean {
  return isFile && SYSTEM_FILES.has(name.toLowerCase())
}

/** Whether a listed name lost bytes that are no UTF-8, so that nothing is found under it though it is there. */
export function hasReplacedBytes(name: string): boolean {
  return name.includes(REPLACEMENT_CHARACTER)
}

/**
 * An entry that was listed: `"gone"` since then, or `"unseen"` where the
 * system does not let it be looked at.
 */
async function lookIn(walk: Walk, folder: Folder, name: string): Promise<Entry | "gone" | "unseen"> {
  const at = join(folder.at, name)
  const path = folder.path === "." ? name : `${folder.path}/${name}`
  try {
    const look = await lookAt(at)
    return { ...look, at, path, name, tie: await walk.tieOf(look.stats, path, at) }
  } catch (error) {
    return isGone(error) && !hasReplacedBytes(name) ? "gone" : "unseen"
  }
}

/** Counts what is no folder, and names it where it is a link that a move would break. */
function countFile(walk: Walk, totals: Totals, { path, stats, target }: Look & { path: string }, depth: number): void {
  addFile(totals, stats)
  if (target !== undefined && isCut(walk, target, depth)) addNamed(walk.found.linksCut, path)
}

/**
 * Adds what lies in a folder to its totals and tells of it, `level` being that
 * of its entries. False when the folder went before it could be listed.
 */
async function walkFolder(walk: Walk, folder: Folder, level: number, totals: Totals): Promise<boolean> {
  throwIfAborted(walk.signal)
  if (performance.now() >= walk.budget.deadline) walk.found.ended = true
  if (walk.found.ended) return true
  let names: string[]
  try {
    names = await readdir(folder.at)
  } catch (error) {
    if (isGone(error)) return false
    addNamed(walk.found.unread, folder.path)
    return true
  }
  names.sort()

  const folders: Folder[] = []
  let unseen = false
  for (let from = 0; from < names.length && !walk.found.ended; from += BATCH_SIZE) {
    throwIfAborted(walk.signal)
    const batch = names.slice(from, from + BATCH_SIZE)
    const allowed = batch.slice(0, take(walk, batch.length))
    for (const entry of await Promise.all(allowed.map((name) => lookIn(walk, folder, name)))) {
      if (entry === "unseen") unseen = true
      if (typeof entry === "string" || isSystemFile(entry.name, entry.stats.isFile())) continue
      const { at, path, name, stats, tie } = entry
      tellEntry(walk, path, entry)
      if (tie === "unreadable") unseen = true
      else if (tie !== undefined) addNamed(walk.found.gitTies, tie)
      const kind = kindOf(stats)
      const listed = !folder.listed && isInstructions(name, folder.name, kind)
      if (listed) addNamed(walk.found.instructions, path)
      if (kind === "folder") {
        folders.push({ at, path, name, mtime: changedAt(stats), listed: folder.listed || listed })
        continue
      }
      countFile(walk, totals, entry, level - 1)
      const time = changedAt(stats)
      walk.onMet?.({ path, level, kind, bytes: Number(stats.size), files: 1, newest: time, oldest: time })
    }
  }
  if (unseen) addNamed(walk.found.unread, folder.path)

  for (const child of folders) {
    const inner = folderTotals(child.mtime)
    if (!(await walkFolder(walk, child, level + 1, inner))) continue
    walk.onMet?.({ path: child.path, level, kind: "folder", ...sumUp(inner) })
    addTotals(totals, inner)
  }
  return true
}

/** What tells the item from another one put in its place. */
async function idAt(path: string): Promise<string> {
  return folderId(await lstat(path, { bigint: true }))
}

/** What a look at a path gives, or `undefined` where nothing is there. */
async function unlessGone<T>(look: Promise<T>): Promise<T | undefined> {
  try {
    return await look
  } catch (error) {
    if (isGone(error)) return undefined
    throw error
  }
}

/**
 * Measures the item at an absolute path, a link never followed, and tells
 * `onMet` of every entry in it, a folder after what it holds. `onEntry` is told
 * of every entry that is counted as it is met, the item itself first, in an
 * order that is the same for the same tree. `spellings` are further absolute
 * paths the item is known by, by which a link can lead into it. `judgedAs`
 * stands for where the item is to lie, so that what counts as instructions is
 * told for there. `undefined` when nothing is at the path, or when the item
 * went or gave way to another while it was measured.
 */
export async function measure(
  path: string,
  budget: WalkBudget,
  options: {
    signal?: AbortSignal
    onMet?: (met: Met) => void
    onEntry?: (entry: Counted) => void
    spellings?: readonly string[]
    judgedAs?: Placed
  } = {},
): Promise<Measure | undefined> {
  const { signal, onMet, onEntry, spellings = [], judgedAs } = options
  throwIfAborted(signal)
  const item = resolve(path)
  const id = await unlessGone(idAt(item))
  const look = await unlessGone(lookAt(item))
  if (id === undefined || look === undefined) return undefined
  const walk: Walk = {
    places: new Set([item, ...spellings.map((spelling) => resolve(spelling))].map(nameKey)),
    budget,
    signal,
    onMet,
    onEntry,
    tieOf: gitTieFinder(),
    found: {
      linksCut: { total: 0, items: [] },
      gitTies: { total: 0, items: [] },
      instructions: { total: 0, items: [] },
      unread: { total: 0, items: [] },
      ended: false,
    },
  }
  const { stats } = look
  const totals = folderTotals(changedAt(stats))
  const kind = kindOf(stats)
  const { name, parent } = judgedAs ?? { name: basename(item), parent: basename(dirname(item)) }
  const listed = isInstructions(name, parent, kind)
  if (listed) addNamed(walk.found.instructions, ".")
  if (take(walk, 1) === 1) {
    tellEntry(walk, ".", look)
    const folder: Folder = { at: item, path: ".", name, mtime: changedAt(stats), listed }
    if (kind !== "folder") countFile(walk, totals, { ...look, path: "." }, -1)
    else if (!(await walkFolder(walk, folder, 1, totals))) return undefined
  }
  if ((await unlessGone(idAt(item))) !== id) return undefined
  return { kind, ...sumUp(totals), ...walk.found }
}
