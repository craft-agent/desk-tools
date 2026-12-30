import { afterAll, describe, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { lstat, readdir } from "node:fs/promises"
import { join, relative } from "node:path"
import { readRecord } from "./box"
import { realDisk } from "./disk"
import { relocate } from "./move"
import {
  boxesOf,
  DESTINATION,
  discardAt,
  factsOf,
  isAmong,
  ITEM,
  itemAt,
  makeDesk,
  OTHER_PLACE,
  PLACE,
  removeDesks,
  thingsAt,
  trashOf,
  type Thing,
} from "./moves.testing"
import { CASES } from "./trials.testing"

afterAll(removeDesks)

/** What of each thing below a path has to stay as it was, by its way from there. */
async function state(path: string) {
  const rows = []
  for (const thing of await thingsAt(path)) {
    const stats = await lstat(thing.path, { bigint: true })
    rows.push({
      way: thing.path.slice(path.length),
      kind: thing.kind,
      content: thing.content ?? thing.target,
      // A link that a move makes anew is another one; its times are kept to what `lutimes` can set.
      id: thing.kind === "link" ? undefined : thing.id,
      mode: thing.kind === "link" ? undefined : stats.mode,
      changed: stats.mtimeNs / 1_000_000n,
    })
  }
  return rows.sort((a, b) => a.way.localeCompare(b.way))
}

/** The records a move leaves, by place, with what lies in each box; `box` is its path from the desk's root. */
async function entries(root: string) {
  const found: { place: string; box: string; record: unknown; holds: Thing[]; inside: string[] }[] = []
  for (const place of [PLACE, OTHER_PLACE]) {
    for (const at of await boxesOf(root, place)) {
      const record = await readRecord(realDisk, { trash: trashOf(root, place), at })
      const inside = (await readdir(at)).sort()
      found.push({ place, box: relative(root, at), record, holds: await thingsAt(join(at, "item", "thing")), inside })
    }
  }
  return found
}

const entry = (place: string, from: string, kind: unknown, reason: string) =>
  expect.objectContaining({
    place,
    inside: ["item", "record.json"],
    record: expect.objectContaining({ version: 1, from, kind, reason, bytes: 0, files: 1 }),
  })

describe("a move that nothing gets in the way of", () => {
  test.each(CASES)("$move of an item: $kind", async ({ move, prepare }) => {
    const trial = await prepare()
    const [before, found] = [await state(trial.at), await entries(trial.root)]

    const result = await trial.run(realDisk)

    const kind = trial.item[0]!.kind
    const after = await entries(trial.root)
    if (move === "discard") expect(result).toEqual({ entry: after[0]!.box })
    else if (move === "replace" || move === "restore over") expect(result).toEqual({ replaced: after[0]!.box })
    else expect(result).toEqual({})
    const to = trial.to ?? join((await boxesOf(trial.root, PLACE))[0]!, "item", "thing")
    expect(await state(to)).toEqual(before)
    expect(await thingsAt(trial.at)).toEqual([])

    if (move === "discard") expect(after).toEqual([entry(PLACE, ITEM, kind, "discarded")])
    if (move === "relocate" || move === "restore") expect(after).toEqual([])
    if (move === "replace") expect(after).toEqual([entry(OTHER_PLACE, DESTINATION, "file", "replaced")])
    if (move === "restore over") expect(after).toEqual([entry(PLACE, ITEM, "file", "replaced")])
    if (trial.over.length > 0) expect(isAmong(after[0]!.holds, trial.over[0]!)).toBe(true)
    if (move === "restore") expect(found).toHaveLength(1)
  })

  test("discard of a pipe goes the way of a file", async () => {
    const root = await makeDesk()
    const at = join(root, PLACE, ITEM)
    execFileSync("mkfifo", [at])
    const { id } = (await itemAt(at)).found
    const result = await discardAt(root, at)
    const [box] = await boxesOf(root, PLACE)
    expect(result).toEqual({ entry: relative(root, box!) })
    expect((await itemAt(join(box!, "item", "thing"))).found).toMatchObject({ kind: "other", id })
  })
})

describe("names of files", () => {
  const NAMES = {
    "with a line break": "two\nlines",
    "composed beyond ASCII": "caf\u00e9",
    "decomposed beyond ASCII": "cafe\u0301",
    "of 255 bytes": "n".repeat(255),
  }

  test.each(Object.entries(NAMES))("%s is discarded and relocated", async (_, name) => {
    const root = await makeDesk()
    for (const move of ["discard", "relocate"]) {
      const at = join(root, PLACE, "drafts", name)
      await Bun.write(at, "named")
      const to = join(root, OTHER_PLACE, "docs", name)
      if (move === "discard") await discardAt(root, at)
      else
        await relocate(
          realDisk,
          await itemAt(at),
          to,
          trashOf(root, PLACE),
          factsOf(`drafts/${name}`),
          trashOf(root, OTHER_PLACE),
        )
      expect(await readdir(join(root, PLACE, "drafts"))).toEqual([])
    }
    const [box] = await boxesOf(root, PLACE)
    expect(await readdir(join(box!, "item"))).toEqual([name])
    expect(await readdir(join(root, OTHER_PLACE, "docs"))).toEqual([name])
  })
})
