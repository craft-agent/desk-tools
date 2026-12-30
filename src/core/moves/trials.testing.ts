import { writeFile } from "node:fs/promises"
import { basename, join } from "node:path"
import { LOCK_FILE } from "./box"
import { realDisk, type Disk } from "./disk"
import { lookAt } from "./identity"
import { discard, relocate, replace, restore, restoreOver, type Item, type MoveResult } from "./move"
import {
  bothTrashes,
  boxesOf,
  DESTINATION,
  discardAt,
  entryOf,
  factsOf,
  isAmong,
  ITEM,
  KINDS,
  makeDesk,
  makeItem,
  OTHER_PLACE,
  PLACE,
  removeDesk,
  REPLACE_FACTS,
  thingsAt,
  trashOf,
  unrecorded,
  watched,
  type Coming,
  type Kind,
  type Thing,
} from "./moves.testing"

const EVERY_KIND = Object.keys(KINDS) as Kind[]
const FILE_KINDS: Kind[] = ["empty file", "full file"]

/** What any of the moves resolves with. */
export type Result = MoveResult & { entry?: string; replaced?: string }

/** One move, ready to run on a desk of its own. */
export type Trial = {
  root: string
  /** Where the item lies as the move starts. */
  at: string
  /** The name it is to get; a discard has none. */
  to: string | undefined
  item: Thing[]
  /** What lies at `to` and is to be replaced. */
  over: Thing[]
  run: (disk: Disk) => Promise<Result>
  /** The same call once more, checked anew as a caller would; "gone" where the item is no longer there. */
  again: () => Promise<Result | "gone">
}

type Parts = Pick<Trial, "root" | "at" | "to"> & {
  run: (disk: Disk, item: Item, over: Item | undefined) => Promise<Result>
}

async function trial({ root, at, to, run }: Parts): Promise<Trial> {
  const checked = async () => {
    const found = await lookAt(realDisk, at)
    const there = to === undefined ? undefined : await lookAt(realDisk, to)
    return { item: found && { at, found }, over: there && { at: to!, found: there } }
  }
  const { item, over } = await checked()
  return {
    root,
    at,
    to,
    item: await thingsAt(at),
    over: to === undefined ? [] : await thingsAt(to),
    run: (disk) => run(disk, item!, over),
    again: async () => {
      const now = await checked()
      return now.item ? run(realDisk, now.item, now.over) : "gone"
    },
  }
}

async function prepared(kind: Kind) {
  const root = await makeDesk()
  const at = join(root, PLACE, ITEM)
  await makeItem(at, kind)
  return { root, at, away: join(root, OTHER_PLACE, DESTINATION) }
}

/** The moves, each with the kinds of item it takes. */
export const MOVES: Record<string, { kinds: Kind[]; prepare: (kind: Kind) => Promise<Trial> }> = {
  discard: {
    kinds: EVERY_KIND,
    prepare: async (kind) => {
      const { root, at } = await prepared(kind)
      const run = (disk: Disk, item: Item) => discard(disk, item, trashOf(root, PLACE), factsOf(ITEM))
      return trial({ root, at, to: undefined, run })
    },
  },
  relocate: {
    kinds: EVERY_KIND,
    prepare: async (kind) => {
      const { root, at, away } = await prepared(kind)
      const run = (disk: Disk, item: Item) =>
        relocate(disk, item, away, trashOf(root, PLACE), factsOf(ITEM), trashOf(root, OTHER_PLACE))
      return trial({ root, at, to: away, run })
    },
  },
  replace: {
    kinds: FILE_KINDS,
    prepare: async (kind) => {
      const { root, at, away } = await prepared(kind)
      await writeFile(away, "the text that is replaced")
      const run = (disk: Disk, item: Item, over: Item | undefined) =>
        over
          ? replace(disk, item, over, ...bothTrashes(root), REPLACE_FACTS)
          : relocate(disk, item, away, trashOf(root, PLACE), REPLACE_FACTS.item, trashOf(root, OTHER_PLACE))
      return trial({ root, at, to: away, run })
    },
  },
  restore: {
    kinds: EVERY_KIND,
    prepare: async (kind) => {
      const { root, at } = await prepared(kind)
      await discardAt(root, at)
      const entry = await entryOf(root, PLACE)
      const run = (disk: Disk, item: Item) => restore(disk, { box: entry.box, item }, at)
      return trial({ root, at: entry.at, to: at, run })
    },
  },
  "restore over": {
    kinds: FILE_KINDS,
    prepare: async (kind) => {
      const { root, at } = await prepared(kind)
      await discardAt(root, at)
      const entry = await entryOf(root, PLACE)
      await writeFile(at, "the text that is replaced")
      const run = (disk: Disk, item: Item, over: Item | undefined) =>
        over
          ? restoreOver(disk, { box: entry.box, item }, over, trashOf(root, PLACE), factsOf(ITEM))
          : restore(disk, { box: entry.box, item }, at)
      return trial({ root, at: entry.at, to: at, run })
    },
  },
}

export type Case = { move: string; kind: Kind; prepare: () => Promise<Trial> }

export const CASES: Case[] = Object.entries(MOVES).flatMap(([move, { kinds, prepare }]) =>
  kinds.map((kind) => ({ move, kind, prepare: () => prepare(kind) })),
)

/**
 * Taking the locks, making a box and giving the locks back are the same in
 * every move, so what differs only in when it happens during those is tried
 * with one trash and with two, and left out for the rest.
 */
const TRIED_THROUGHOUT = new Set(["discard of full file", "replace of full file"])

/**
 * The operations a case runs when nothing gets in its way, and the first and
 * the last of them that a table has to try: from the first one about the desk
 * to the last one before the locks are given back.
 */
export async function stepsOf({ move, kind, prepare }: Case) {
  const trial = await prepare()
  const ran: Coming[] = []
  await trial.run(watched((coming) => void ran.push(coming)))
  await removeDesk(trial)
  const ops = ran.map(({ op }) => op)
  if (TRIED_THROUGHOUT.has(`${move} of ${kind}`)) return { ops, first: 1, steps: ran.length }
  const first = ran.findIndex(({ path }) => path === trial.at || path === trial.to) + 1
  const given = ran.findIndex(({ path }, index) => index >= first && basename(path).startsWith(LOCK_FILE))
  return { ops, first, steps: given }
}

/** Every point of a case at which its process can die: after how many steps. */
export async function deathsOf(row: Case) {
  const { steps, first } = await stepsOf(row)
  return Array.from({ length: steps - first + 1 }, (_, index) => ({ row, done: first - 1 + index }))
}

/** The folders of the desk that the moves of a trial take from and put to. */
export const deskFolders = (root: string) => [join(root, PLACE, "drafts"), join(root, OTHER_PLACE, "docs")]

/** The names that making, looking at and dropping a box is about. */
const BOX_NAMES =
  /^(\.trash|\.gitignore|\.lock(\.[0-9a-f]*)?|record\.json|item|returned(-\w+)?|\d{8}T\d{6}-[a-z0-9]{6})$/

/**
 * Whether an operation sees and changes nothing that another program or call
 * reaches: the folders and record of a box of the call's own, and the folders
 * of the desk. `shared` is a box that both take from.
 */
export function isBlind({ path }: Coming, root: string, shared?: string): boolean {
  if (shared && path.startsWith(shared)) return false
  const folders = deskFolders(root)
  return BOX_NAMES.test(basename(path)) || folders.includes(path)
}

export const lostText = (thing: Thing) => `lost the ${thing.kind} "${thing.content ?? thing.target ?? thing.path}"`

/** The things of an item, and of what it replaces, that lie nowhere on the desk any more. */
export async function lost(trial: Trial): Promise<string[]> {
  const desk = await thingsAt(trial.root)
  return [...trial.item, ...trial.over].filter((thing) => !isAmong(desk, thing)).map(lostText)
}

/** What no run of a move may leave, however it ends: a thing lost, or a box without a record. */
export async function harm(trial: Trial): Promise<string[]> {
  return [...(await lost(trial)), ...(await unrecorded(trial.root))]
}

export async function liesAt(path: string, thing: Thing): Promise<boolean> {
  return isAmong((await thingsAt(path)).slice(0, 1), thing)
}

/** Whether the item is where its move takes it: at the new name, or for a discard in a box of its place. */
export async function arrived(trial: Trial): Promise<boolean> {
  if (trial.to !== undefined) return liesAt(trial.to, trial.item[0]!)
  for (const box of await boxesOf(trial.root, PLACE)) {
    if (await liesAt(join(box, "item", "thing"), trial.item[0]!)) return true
  }
  return false
}

/** What a result names that does not hold what it should: the box of the item, and of what was replaced. */
export async function misnamed(trial: Trial, result: Pick<Result, "entry" | "replaced">): Promise<string[]> {
  const named = [
    { key: "entry", box: result.entry, thing: trial.item[0]! },
    { key: "replaced", box: result.replaced, thing: trial.over[0]! },
  ]
  const wrong = []
  for (const { key, box, thing } of named) {
    if (box && !(await liesAt(join(trial.root, box, "item", "thing"), thing)))
      wrong.push(`\`${key}\` names a wrong box`)
  }
  return wrong
}

/** What is wrong with how a move that nothing interfered with has ended: run again after a failed step, or a death. */
export async function illEnded(trial: Trial, again: unknown): Promise<string[]> {
  if (typeof again !== "object" || again === null || "newer" in again) return [`run again: ${JSON.stringify(again)}`]
  const there = (await arrived(trial)) ? [] : ["run again, the item is not at its destination"]
  return [...there, ...(await misnamed(trial, again))]
}
