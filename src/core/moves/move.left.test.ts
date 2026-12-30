import { afterAll, describe, expect, test } from "bun:test"
import { readdir, rm } from "node:fs/promises"
import { join } from "node:path"
import { contentOf, readRecord, type Box, type BoxContent, type BoxRecord } from "./box"
import { realDisk } from "./disk"
import { lookAt } from "./identity"
import { restore } from "./move"
import {
  ageLocks,
  boxesOf,
  complaintsOf,
  faulty,
  isAmong,
  isInTrash,
  OTHER_PLACE,
  PLACE,
  removeDesk,
  removeDesks,
  rowsOf,
  TABLE_TIMEOUT_MS,
  thingsAt,
  trashOf,
  type Thing,
} from "./moves.testing"
import { CASES, deathsOf, deskFolders, type Case } from "./trials.testing"

afterAll(removeDesks)

type LeftBox = { place: string; box: Box; record: BoxRecord | undefined; content: BoxContent | undefined }

async function boxesLeft(root: string): Promise<LeftBox[]> {
  const left = []
  for (const place of [PLACE, OTHER_PLACE]) {
    for (const at of await boxesOf(root, place)) {
      const box = { trash: trashOf(root, place), at }
      const record = await readRecord(realDisk, box)
      left.push({ place, box, record, content: record && (await contentOf(realDisk, box, record)) })
    }
  }
  return left
}

/** Removes, as by hand, everything that lies at a place of the desk where the moves of a trial take from or put to. */
async function clear(root: string): Promise<void> {
  for (const folder of deskFolders(root)) {
    for (const name of await readdir(folder)) await rm(join(folder, name), { recursive: true })
  }
}

/** The name a person would bring an item back to: its own, or another one where something else has it by now. */
async function nameFor(
  root: string,
  { place, record }: LeftBox,
  found: { id: string; target?: string },
): Promise<string> {
  const own = join(root, place, record!.from)
  for (let name = own, nth = 1; ; name = `${own}.${(nth += 1)}`) {
    const there = await lookAt(realDisk, name)
    const same =
      there && there.kind !== "folder" && (found.target ? there.target === found.target : there.id === found.id)
    if (!there || same) return name
  }
}

/**
 * Restores every item of every box, and says which restore failed or changed
 * what lay on the desk. `before` is the desk as it was, `after` what it is then.
 */
async function restoreAll(root: string, left: LeftBox[], before: Thing[]) {
  const wrong: string[] = []
  const items = left.filter(({ content }) => content?.state === "item")
  if (items.length === 0) return { wrong, after: before }
  for (const entry of items) {
    const { at, look } = entry.content as Extract<BoxContent, { state: "item" }>
    const run = restore(realDisk, { box: entry.box, item: { at, found: look } }, await nameFor(root, entry, look))
    await run.catch((error) => wrong.push(`restore failed: ${error.message}`))
  }
  const after = (await thingsAt(root)).filter((thing) => !isInTrash(thing.path))
  for (const thing of before) {
    if (!after.some((now) => now.path === thing.path && isAmong([now], thing))) wrong.push(`overwrote ${thing.path}`)
  }
  if ((await boxesLeft(root)).some(({ content }) => content?.state === "unclear")) wrong.push("unclear once restored")
  return { wrong, after }
}

/**
 * Lets the process die after `done` steps, and looks at what the boxes hold.
 * With `cleared`, a person then removes what lies at the places of the desk, so
 * that what a box holds is the only copy of it.
 */
async function leftAfter(row: Case, done: number, cleared: boolean, seen: Map<string, number>): Promise<string[]> {
  const wrong: string[] = []
  const trial = await row.prepare()
  const death = faulty((coming) => coming.nth > done)
  await trial.run(death.disk).catch(() => {})
  if (death.fired === 0) {
    await removeDesk(trial)
    return wrong
  }
  const say = (text: string) => wrong.push(`${row.move} of ${row.kind}, dead after step ${done}: ${text}`)
  if (cleared) await clear(trial.root)
  const [left, things] = [await boxesLeft(trial.root), await thingsAt(trial.root)]
  for (const { box, content } of left) {
    seen.set(content?.state ?? "no record", (seen.get(content?.state ?? "no record") ?? 0) + 1)
    if (content?.state === "unclear") say("a box is unclear")
    // Without a record there is nothing to judge a box by, so it must hold nothing.
    if (!content && (await thingsAt(box.at)).some((thing) => thing.kind !== "folder")) say("no record, yet it holds")
  }
  const desk = things.filter((thing) => !isInTrash(thing.path))
  const trashed = things.filter((thing) => isInTrash(thing.path))
  const originals = [trial.item[0]!, ...trial.over.slice(0, 1)]
  const due = originals.filter((thing) => !isAmong(desk, thing) && (!cleared || isAmong(trashed, thing)))
  const items = left.flatMap(({ content }) => (content?.state === "item" ? [content.at] : []))
  for (const thing of due) {
    if (!things.some((other) => items.includes(other.path) && isAmong([other], thing))) {
      say(`no box has the ${thing.kind} "${thing.content ?? thing.target}" as an item`)
    }
  }
  await ageLocks(trial.root)
  const { wrong: restored, after } = await restoreAll(trial.root, left, desk)
  for (const text of restored) say(text)
  for (const thing of due) if (!isAmong(after, thing)) say(`not brought back: the ${thing.kind}`)
  await removeDesk(trial)
  return wrong
}

describe("what the boxes hold after a process died", () => {
  test.each([
    { when: "as it was left", cleared: false, rows: CASES },
    // Only a file gets further names, which can end up as the only one; for the rest this would repeat the above.
    {
      when: "once a person has removed what lay at the desk",
      cleared: true,
      rows: CASES.filter(({ kind }) => kind === "empty file" || kind === "full file"),
    },
  ])(
    "is found and restored $when",
    async ({ cleared, rows }) => {
      const seen = new Map<string, number>()
      const table = await rowsOf(rows, deathsOf)
      const complaints = await complaintsOf(table, ({ row, done }) => leftAfter(row, done, cleared, seen))
      expect(complaints).toEqual([])
      expect(seen.get("item")).toBeGreaterThan(50)
      expect(seen.get("empty")).toBeGreaterThan(50)
      if (!cleared) expect(seen.get("leftover")).toBeGreaterThan(20)
    },
    TABLE_TIMEOUT_MS,
  )
})
