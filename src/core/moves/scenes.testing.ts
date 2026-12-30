import { symlink, writeFile } from "node:fs/promises"
import { basename, join } from "node:path"
import type { Disk } from "./disk"
import { discard, relocate, replace, restore, restoreOver, type Entry, type Item } from "./move"
import {
  bothTrashes,
  DESTINATION,
  discardAt,
  entryOf,
  factsOf,
  ITEM,
  itemAt,
  makeDesk,
  OTHER_PLACE,
  PLACE,
  REPLACE_FACTS,
  thingsAt,
  trashOf,
  type Thing,
} from "./moves.testing"
import type { Result } from "./trials.testing"

/** One of two calls of our own, on a desk they share. */
export type Call = {
  run: (disk: Disk) => Promise<Result>
  /** What it moves, and where that lies once it has succeeded. */
  item: Thing
  place: (result: Result) => string
  /** The names it takes something from. */
  takes: string[]
}

/** Two calls, what has to be somewhere once both have ended, and the box they both take from. */
export type Pair = { root: string; calls: [Call, Call]; originals: Thing[]; shared?: string }

/** A desk for two calls: how it is made, and the calls as they are checked on it, which another process can do too. */
export type Scene = { make: () => Promise<string>; read: (root: string) => Promise<Omit<Pair, "root">> }

const atOf = (root: string) => join(root, PLACE, ITEM)
const toOf = (root: string) => join(root, OTHER_PLACE, DESTINATION)
const otherOf = (root: string) => join(root, PLACE, "drafts/other")

async function desk(): Promise<string> {
  const root = await makeDesk()
  await writeFile(atOf(root), "the item's own text")
  return root
}

async function linked(): Promise<string> {
  const root = await makeDesk()
  await symlink("nowhere", atOf(root))
  return root
}

async function withDestination(): Promise<string> {
  const root = await desk()
  await writeFile(toOf(root), "the text that is replaced")
  return root
}

async function discarded(): Promise<string> {
  const root = await desk()
  await discardAt(root, atOf(root))
  return root
}

const thingAt = async (path: string) => (await thingsAt(path))[0]!

async function relocating(root: string, to: string): Promise<Call> {
  const at = atOf(root)
  const item = await itemAt(at)
  const run = (disk: Disk) => relocate(disk, item, to, trashOf(root, PLACE), factsOf(ITEM), trashOf(root, OTHER_PLACE))
  return { run, item: await thingAt(at), place: () => to, takes: [at] }
}

/** A discard of what lies at `at`, or of what is checked to come to lie there. */
function discarding(root: string, place: string, item: Item, thing: Thing): Call {
  const run = (disk: Disk) => discard(disk, item, trashOf(root, place), factsOf(ITEM))
  const lies = ({ entry }: Result) => join(root, entry!, "item", basename(item.at))
  return { run, item: thing, place: lies, takes: [item.at] }
}

async function replacing(root: string, at: string): Promise<Call> {
  const to = toOf(root)
  const [item, over] = [await itemAt(at), await itemAt(to)]
  const run = (disk: Disk) => replace(disk, item, over, ...bothTrashes(root), REPLACE_FACTS)
  return { run, item: await thingAt(at), place: () => to, takes: [at, to] }
}

/** The one box of the desk's trash, with its item as it is checked and as a thing. */
async function entryIn(root: string): Promise<{ entry: Entry; thing: Thing }> {
  const { box, at } = await entryOf(root, PLACE)
  return { entry: { box, item: await itemAt(at) }, thing: await thingAt(at) }
}

function restoring(root: string, { box, item }: Entry, thing: Thing): Call {
  const run = (disk: Disk) => restore(disk, { box, item }, atOf(root))
  return { run, item: thing, place: () => atOf(root), takes: [item.at] }
}

async function restoringOver(root: string, entry: Entry, thing: Thing): Promise<Call> {
  const at = atOf(root)
  const over = await itemAt(at)
  const run = (disk: Disk) => restoreOver(disk, entry, over, trashOf(root, PLACE), factsOf(ITEM))
  return { run, item: thing, place: () => at, takes: [entry.item.at, at] }
}

async function relocateAndDiscard(root: string): Promise<Omit<Pair, "root">> {
  const [item, thing] = [await itemAt(atOf(root)), await thingAt(atOf(root))]
  return { calls: [await relocating(root, toOf(root)), discarding(root, PLACE, item, thing)], originals: [thing] }
}

export const PAIRS: Record<string, Scene> = {
  "relocate and relocate to one name": {
    make: desk,
    read: async (root) => ({
      calls: [await relocating(root, toOf(root)), await relocating(root, toOf(root))],
      originals: [await thingAt(atOf(root))],
    }),
  },
  "relocate and relocate to two names": {
    make: desk,
    read: async (root) => ({
      calls: [await relocating(root, toOf(root)), await relocating(root, `${toOf(root)}-too`)],
      originals: [await thingAt(atOf(root))],
    }),
  },
  "relocate and discard": { make: desk, read: relocateAndDiscard },
  "relocate and discard of a link": { make: linked, read: relocateAndDiscard },
  "discard and discard": {
    make: desk,
    read: async (root) => {
      const [item, thing] = [await itemAt(atOf(root)), await thingAt(atOf(root))]
      return {
        calls: [discarding(root, PLACE, item, thing), discarding(root, PLACE, item, thing)],
        originals: [thing],
      }
    },
  },
  "replace and replace": {
    make: async () => {
      const root = await withDestination()
      await writeFile(otherOf(root), "a second file for one destination")
      return root
    },
    read: async (root) => ({
      calls: [await replacing(root, atOf(root)), await replacing(root, otherOf(root))],
      originals: [await thingAt(atOf(root)), await thingAt(otherOf(root)), await thingAt(toOf(root))],
    }),
  },
  "replace and discard of the destination": {
    make: withDestination,
    read: async (root) => {
      const over = await thingAt(toOf(root))
      const other = discarding(root, OTHER_PLACE, await itemAt(toOf(root)), over)
      return { calls: [await replacing(root, atOf(root)), other], originals: [await thingAt(atOf(root)), over] }
    },
  },
  "restore and restore": {
    make: discarded,
    read: async (root) => {
      const { entry, thing } = await entryIn(root)
      return {
        calls: [restoring(root, entry, thing), restoring(root, entry, thing)],
        originals: [thing],
        shared: entry.box.at,
      }
    },
  },
  "restore and discard of what it brings back": {
    make: discarded,
    read: async (root) => {
      const { entry, thing } = await entryIn(root)
      const other = discarding(root, PLACE, { at: atOf(root), found: entry.item.found }, thing)
      return { calls: [restoring(root, entry, thing), other], originals: [thing], shared: entry.box.at }
    },
  },
}

async function discardedAndTaken(): Promise<string> {
  const root = await discarded()
  await writeFile(atOf(root), "the text that is replaced")
  return root
}

/** The pairs above, and those of a restore over a file, which only a lock holds apart. */
export const LOCKED_PAIRS: Record<string, Scene> = {
  ...PAIRS,
  "restore over and restore over": {
    make: discardedAndTaken,
    read: async (root) => {
      const { entry, thing } = await entryIn(root)
      return {
        calls: [await restoringOver(root, entry, thing), await restoringOver(root, entry, thing)],
        originals: [thing, await thingAt(atOf(root))],
      }
    },
  },
  "restore over and discard of the destination": {
    make: discardedAndTaken,
    read: async (root) => {
      const { entry, thing } = await entryIn(root)
      const over = await thingAt(atOf(root))
      const other = discarding(root, PLACE, await itemAt(atOf(root)), over)
      return { calls: [await restoringOver(root, entry, thing), other], originals: [thing, over] }
    },
  },
}

export async function pairOn({ make, read }: Scene): Promise<Pair> {
  const root = await make()
  return { root, ...(await read(root)) }
}
