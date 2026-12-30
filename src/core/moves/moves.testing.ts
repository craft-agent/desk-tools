import {
  chmod,
  link,
  lstat,
  lutimes,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  readlink,
  realpath,
  rm,
  symlink,
  utimes,
  writeFile,
} from "node:fs/promises"
import { tmpdir } from "node:os"
import { basename, dirname, join, sep } from "node:path"
import { folderId } from "../layout/folders"
import { LOCK_FILE, type Box, type TrashPlace } from "./box"
import { realDisk, type Disk } from "./disk"
import { lookAt } from "./identity"
import { discard, type Item } from "./move"

const PAST = 1_600_000_000
/** How many trials of a table run at once. */
const AT_ONCE = 8
/** Each table runs hundreds of moves or more, which a busy machine takes longer over than one test is given. */
export const TABLE_TIMEOUT_MS = 60_000

export const ITEM = "drafts/thing"
export const PLACE = "Projects/Acme"
export const OTHER_PLACE = "Projects/Beta"
/** Where a move to the other place takes the item, from that place. */
export const DESTINATION = "docs/thing"

/** Every kind of item that a move takes. */
export const KINDS = {
  "empty file": (path: string) => writeFile(path, ""),
  "full file": (path: string) => writeFile(path, "the item's own text"),
  folder: async (path: string) => {
    await mkdir(join(path, "sub"), { recursive: true })
    await writeFile(join(path, "a.txt"), "first of the folder")
    await writeFile(join(path, "sub/b.txt"), "second of the folder")
    await symlink("../nowhere", join(path, "sub/link"))
  },
  "empty folder": (path: string) => mkdir(path),
  "link to nothing": (path: string) => symlink("nowhere", path),
  "link to a folder": (path: string) => symlink(join(path, "../../../../shelf"), path),
  "relative link": (path: string) => symlink("../../../shelf/inside.txt", path),
}

export type Kind = keyof typeof KINDS

/** A file, a folder or a link as it lies on the disk. */
export type Thing = { path: string; kind: string; id: string; links: number; content?: string; target?: string }

export async function thingsAt(path: string): Promise<Thing[]> {
  const stats = await lstat(path, { bigint: true }).catch(() => undefined)
  if (!stats) return []
  const own = { path, id: folderId(stats), links: Number(stats.nlink) }
  if (stats.isSymbolicLink()) return [{ ...own, kind: "link", target: await readlink(path) }]
  if (!stats.isDirectory()) return [{ ...own, kind: "file", content: await readFile(path, "utf8") }]
  const inner = []
  for (const name of await readdir(path)) {
    if (name !== "record.json" && name !== ".gitignore") inner.push(...(await thingsAt(join(path, name))))
  }
  return [{ ...own, kind: "folder" }, ...inner]
}

/** Whether a thing is still among others: a link by its target, all else by its number and content. */
export function isAmong(things: Thing[], sought: Thing): boolean {
  return things.some(
    (thing) =>
      thing.kind === sought.kind &&
      (sought.kind === "link" ? thing.target === sought.target : thing.id === sought.id) &&
      thing.content === sought.content,
  )
}

export function trashOf(root: string, place: string): TrashPlace {
  return { path: `${place}/.trash`, at: join(root, place, ".trash"), closed: false }
}

/** The boxes of a place, by the folder of each. */
export async function boxesOf(root: string, place: string): Promise<string[]> {
  const trash = trashOf(root, place).at
  const names = await readdir(trash).catch(() => [])
  return names.filter((name) => name !== ".gitignore" && !name.startsWith(LOCK_FILE)).map((name) => join(trash, name))
}

export async function allBoxes(root: string): Promise<string[]> {
  return [...(await boxesOf(root, PLACE)), ...(await boxesOf(root, OTHER_PLACE))]
}

export const isInTrash = (path: string) => path.includes(`${sep}.trash${sep}`)

/** The trashes of both places, as a replacement takes them: of the item, then of what it replaces. */
export const bothTrashes = (root: string) => [trashOf(root, PLACE), trashOf(root, OTHER_PLACE)] as const

/** Lets the time pass after which what a call left behind of a lock is taken over. */
export async function ageLocks(root: string): Promise<void> {
  for (const place of [PLACE, OTHER_PLACE]) {
    const trash = trashOf(root, place).at
    for (const name of await readdir(trash).catch(() => [])) {
      if (name.startsWith(LOCK_FILE)) await utimes(join(trash, name), PAST, PAST)
    }
  }
}

/** A disk on which no lock is taken, for what has to hold where a lock does not reach. */
export function lockless(disk: Disk): Disk {
  const writeNew = (path: string, text: string) =>
    basename(path).startsWith(LOCK_FILE) ? Promise.resolve() : disk.writeNew(path, text)
  return { ...disk, writeNew }
}

/** The boxes that hold something without a record beside it, which no move may leave. */
export async function unrecorded(root: string): Promise<string[]> {
  const found = []
  for (const box of await allBoxes(root)) {
    const inside = await readdir(box)
    if (inside.includes("record.json")) continue
    const folders = inside.filter((name) => name === "item" || name.startsWith("returned-"))
    const filled = await Promise.all(folders.map(async (name) => (await readdir(join(box, name))).length > 0))
    if (inside.includes("second") || filled.includes(true)) found.push(box)
  }
  return found
}

/** A promise, so that desks made at once share one folder: each would make its own, and only the last be removed. */
let base: Promise<string> | undefined
let made = 0

/** A table removes each desk as it is done with: thousands of them take much longer to remove at once. */
export async function removeDesk({ root }: { root: string }): Promise<void> {
  await rm(root, { recursive: true, force: true })
}

export async function removeDesks(): Promise<void> {
  if (base) await rm(await base, { recursive: true, force: true })
  base = undefined
}

/** A desk of two projects, each with a place for items, and a folder that links lead to. */
export async function makeDesk(): Promise<string> {
  base ??= mkdtemp(join(tmpdir(), "moves-")).then((path) => realpath(path))
  const root = join(await base, String((made += 1)))
  for (const folder of [`${PLACE}/drafts`, `${OTHER_PLACE}/docs`, "shelf", "elsewhere"]) {
    await mkdir(join(root, folder), { recursive: true })
  }
  await writeFile(join(root, "shelf/inside.txt"), "what links lead to")
  return root
}

/** An item of a kind with times and modes of its own, so that a change of either shows. */
export async function makeItem(path: string, kind: Kind): Promise<void> {
  await KINDS[kind](path)
  for (const thing of (await thingsAt(path)).reverse()) {
    if (thing.kind === "link") await lutimes(thing.path, PAST, PAST)
    else {
      await chmod(thing.path, thing.kind === "folder" ? 0o750 : 0o640)
      await utimes(thing.path, PAST, PAST)
    }
  }
}

export async function itemAt(at: string): Promise<Item> {
  const found = await lookAt(realDisk, at)
  if (!found) throw new Error(`Nothing at ${at}`)
  return { at, found }
}

export const factsOf = (from: string) => ({ from, bytes: 0, files: 1 })

/** The facts of a replacement of what lies at the destination by the item. */
export const REPLACE_FACTS = { item: factsOf(ITEM), over: factsOf(DESTINATION) }

export const discardAt = async (root: string, at: string, disk: Disk = realDisk) =>
  discard(disk, await itemAt(at), trashOf(root, PLACE), factsOf(ITEM))

/** The box of a place that holds an item of this name, and the item there. */
export async function entryOf(root: string, place: string, name = "thing"): Promise<{ box: Box; at: string }> {
  for (const at of await boxesOf(root, place)) {
    if ((await thingsAt(join(at, "item", name))).length > 0) {
      return { box: { trash: trashOf(root, place), at }, at: join(at, "item", name) }
    }
  }
  throw new Error(`No box of ${place} holds ${name}`)
}

/** One file under each of the names. */
export async function file(...names: string[]): Promise<void> {
  const [first, ...others] = names
  for (const name of names) await mkdir(dirname(name), { recursive: true })
  await writeFile(first!, "words")
  for (const name of others) await link(first!, name)
}

/** The rows that each entry of a table comes to, found for all of them first, so that each row can be one run. */
export async function rowsOf<T, R>(entries: T[], rows: (entry: T) => Promise<R[]>): Promise<R[]> {
  return (await Promise.all(entries.map(rows))).flat()
}

/** Runs a table a few rows at a time, and gives every row's complaint at once. */
export async function complaintsOf<T>(rows: T[], complain: (row: T) => Promise<string[]>): Promise<string[]> {
  const complaints: string[] = []
  let next = 0
  const work = async () => {
    while (next < rows.length) complaints.push(...(await complain(rows[next++]!)))
  }
  await Promise.all(Array.from({ length: AT_ONCE }, work))
  return complaints
}

/** One operation a move is about to run: the how-manieth, which, and on what path. */
export type Coming = { nth: number; op: keyof Disk; path: string }

/** A disk that does something before each operation, and may fail it there, or once it is done. */
export function watched(before: (coming: Coming) => Promise<void> | void, after?: (coming: Coming) => void): Disk {
  let count = 0
  const wrapped = Object.entries(realDisk).map(([op, run]) => [
    op,
    async (...args: unknown[]) => {
      const path = args[op === "symlink" ? 1 : 0] as string
      const coming = { nth: (count += 1), op: op as keyof Disk, path }
      await before(coming)
      const done = await (run as (...given: unknown[]) => unknown)(...args)
      after?.(coming)
      return done
    },
  ])
  return Object.fromEntries(wrapped) as Disk
}

export function systemError(code: string, about: string): Error {
  return Object.assign(new Error(`${code}: ${about}`), { code })
}

/**
 * A disk on which the operations that `fails` picks fail: how many did, and
 * every one that was about to run. With `done`, each is carried out first and
 * fails all the same, as a call to a network file system can.
 */
export function faulty(fails: (coming: Coming) => boolean, code = "EIO", done = false) {
  const state = { fired: 0, ops: [] as Coming[] }
  const fail = (coming: Coming) => {
    if (!fails(coming)) return
    state.fired += 1
    throw systemError(code, `at ${coming.op} of ${coming.path.split(sep).slice(-3).join("/")}`)
  }
  const disk = watched(
    (coming) => {
      state.ops.push(coming)
      if (!done) fail(coming)
    },
    done ? fail : undefined,
  )
  return Object.assign(state, { disk })
}

/** What a run failed with, or `undefined` where it succeeded. */
export const errorOf = (run: Promise<unknown>): Promise<any> =>
  run.then(
    () => undefined,
    (error) => error,
  )

export function signal() {
  let done = () => {}
  const promise = new Promise<void>((resolve) => (done = resolve))
  return { promise, done }
}

export async function failureOf(run: Promise<unknown>): Promise<any> {
  return run.then(
    () => {
      throw new Error("Expected the move to fail")
    },
    (error) => error,
  )
}
