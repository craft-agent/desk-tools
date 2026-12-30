import { afterAll, describe, expect, test } from "bun:test"
import { link, mkdir, rename, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { contentOf, readRecord, trashNames, type Box, type BoxRecord, type TrashNames } from "./box"
import { realDisk } from "./disk"
import { restore } from "./move"
import {
  ageLocks,
  boxesOf,
  discardAt,
  file,
  ITEM,
  makeDesk,
  PLACE,
  removeDesks,
  systemError,
  thingsAt,
  trashOf,
  watched,
} from "./moves.testing"

afterAll(removeDesks)

/** What a box holds, asked by itself and with the counts of its trash, which has to come to the same. */
async function holdsOf(box: Box, disk = realDisk) {
  const record = (await readRecord(realDisk, box))!
  const ask = (counts?: TrashNames) =>
    contentOf(disk, box, record, counts).catch((error) => ({ state: "failed" as const, code: error.code }))
  const alone = await ask()
  expect(await ask(trashNames(disk, box.trash))).toEqual(alone)
  return alone
}

/** A box of a name of its own choosing, so that which of two is the later is not left to chance. */
async function boxNamed(root: string, name: string, reason: BoxRecord["reason"]) {
  const box = { trash: trashOf(root, PLACE), at: join(trashOf(root, PLACE).at, name) }
  await mkdir(join(box.at, "item"), { recursive: true })
  const record = { version: 1, from: ITEM, kind: "file", bytes: 5, files: 1, discarded: "", reason }
  await writeFile(join(box.at, "record.json"), JSON.stringify(record))
  return box
}

describe("a file whose only names lie in the trash, in several boxes", () => {
  /** A desk whose file was discarded `calls` times by a process that died right after giving it a further name. */
  async function interrupted(calls: number) {
    const root = await makeDesk()
    const at = join(root, PLACE, ITEM)
    await writeFile(at, "words")
    for (let call = 0; call < calls; call += 1) {
      let linked = false
      const dying = watched(({ op }) => {
        if (linked) throw systemError("EIO", "dead")
        linked = op === "link"
      })
      await discardAt(root, at, dying).catch(() => {})
      await ageLocks(root)
    }
    return { root, at }
  }

  /** The boxes of the desk in the order of their names, with what each holds. */
  async function boxes(root: string) {
    const found = []
    for (const at of (await boxesOf(root, PLACE)).sort()) {
      const box = { trash: trashOf(root, PLACE), at }
      found.push({ box, holds: await holdsOf(box) })
    }
    return found
  }

  const states = async (root: string): Promise<string[]> => (await boxes(root)).map(({ holds }) => holds.state)

  test.each([2, 3])("is the item of the last of %i boxes alone, and comes back from there", async (calls) => {
    const { root, at } = await interrupted(calls)
    const others = Array<string>(calls - 1).fill("leftover")
    await rm(at)
    expect(await states(root)).toEqual([...others, "item"])
    const { box, holds } = (await boxes(root)).at(-1)!
    if (holds.state !== "item") throw new Error(holds.state)
    expect(await restore(realDisk, { box, item: { at: holds.at, found: holds.look } }, at)).toEqual({})
    expect((await thingsAt(at))[0]).toMatchObject({ content: "words" })
    expect(await states(root)).toEqual(others)
  })

  test("is a leftover in every box while it has a name outside the trash", async () => {
    const { root } = await interrupted(2)
    expect(await states(root)).toEqual(["leftover", "leftover"])
  })

  test("stays a leftover in a later box where an earlier one holds it as the item", async () => {
    const root = await makeDesk()
    const [first, later] = [await boxNamed(root, "a", "discarded"), await boxNamed(root, "b", "given_up")]
    await file(join(first.at, "item/thing"), join(later.at, "item/thing"))
    expect(await states(root)).toEqual(["item", "leftover"])
  })

  test("counts a name in a box that is unclear, also one under a name of its own", async () => {
    const root = await makeDesk()
    const [first, later] = [await boxNamed(root, "a", "given_up"), await boxNamed(root, "b", "given_up")]
    await file(join(first.at, "item/thing"), join(later.at, "notes"))
    expect((await holdsOf(first)).state).toBe("item")
  })

  test.each([
    { fails: "cannot be read", op: "readdir", name: "", code: "EIO" },
    { fails: "goes away as it is counted", op: "lstat", name: "item/thing", code: "ENOENT" },
  ])("says nothing where what another box holds $fails, since the count is then unknown", async (row) => {
    const root = await makeDesk()
    const [first, later] = [await boxNamed(root, "a", "given_up"), await boxNamed(root, "b", "given_up")]
    await file(join(first.at, "item/thing"), join(later.at, "item/thing"))
    const disk = watched(({ op, path }) => {
      if (op === row.op && path === join(later.at, row.name)) throw systemError(row.code, "at the other box")
    })
    expect(await holdsOf(first, disk)).toEqual({ state: "failed", code: row.code })
  })

  test("counts a name that the system would leave", async () => {
    const root = await makeDesk()
    const [first, later] = [await boxNamed(root, "a", "given_up"), await boxNamed(root, "b", "given_up")]
    await file(join(first.at, "item/thing"), join(later.at, "item/.DS_Store"))
    expect((await holdsOf(first)).state).toBe("item")
  })

  test.each([
    ["has no record", (box: string) => rm(join(box, "record.json"))],
    ["holds another file besides", (box: string) => writeFile(join(box, "second"), "other")],
  ])("is the item of an earlier box where the later one %s", async (_, spoil) => {
    const root = await makeDesk()
    const [first, later] = [await boxNamed(root, "a", "given_up"), await boxNamed(root, "b", "given_up")]
    await file(join(first.at, "item/thing"), join(later.at, "item/thing"))
    await spoil(later.at)
    expect((await holdsOf(first)).state).toBe("item")
  })
})

describe("counts that were taken before the trash changed", () => {
  /** What a box holds with these counts and without them. */
  async function both(box: Box, counts: TrashNames) {
    const record = (await readRecord(realDisk, box))!
    return [
      (await contentOf(realDisk, box, record, counts)).state,
      (await contentOf(realDisk, box, record)).state,
    ] as const
  }

  /** A box that holds a file as given up, with counts taken while the desk had a name of it. */
  async function counted() {
    const root = await makeDesk()
    const onDesk = join(root, PLACE, ITEM)
    const box = await boxNamed(root, "b", "given_up")
    await file(join(box.at, "item/thing"), onDesk)
    return { root, onDesk, box }
  }

  test("may call a leftover what a box that came since makes the item", async () => {
    const { root, onDesk, box } = await counted()
    const counts = trashNames(realDisk, box.trash)
    await counts()
    const came = await boxNamed(root, "a", "given_up")
    await rename(onDesk, join(came.at, "item/thing"))
    expect(await both(box, counts)).toEqual(["leftover", "item"])
    expect(await both(came, counts)).toEqual(["leftover", "leftover"])
  })

  test("may call the item what a box that went since leaves a leftover", async () => {
    const { root, onDesk, box } = await counted()
    const goes = await boxNamed(root, "a", "given_up")
    await rename(onDesk, join(goes.at, "item/thing"))
    const counts = trashNames(realDisk, box.trash)
    await counts()
    await rename(join(goes.at, "item/thing"), onDesk)
    await rm(goes.at, { recursive: true })
    expect(await both(box, counts)).toEqual(["item", "leftover"])
  })

  test("count a box by itself where it could not be counted, and only that count can fail", async () => {
    const { root, box } = await counted()
    const other = await boxNamed(root, "a", "discarded")
    await writeFile(join(other.at, "item/thing"), "another file")
    let dropped = false
    const disk = watched(({ op, path }) => {
      if (dropped || op !== "readdir" || path !== other.at) return
      dropped = true
      throw systemError("ENOENT", "gone in the middle of its count")
    })
    const counts = trashNames(disk, box.trash)
    expect(await both(box, counts)).toEqual(["leftover", "leftover"])
    await rm(other.at, { recursive: true })
    expect(await both(box, counts)).toEqual(["leftover", "leftover"])
  })
})

describe("a trash with many boxes", () => {
  test("tells nothing where the count meets a folder with more entries than a move leaves", async () => {
    const root = await makeDesk()
    const [first, later] = [await boxNamed(root, "a", "given_up"), await boxNamed(root, "b", "given_up")]
    await file(join(first.at, "item/thing"), join(later.at, "item/thing"))
    await Promise.all(Array.from({ length: 64 }, (_, index) => writeFile(join(later.at, `item/${index}`), "")))
    expect(await holdsOf(first)).toEqual({ state: "failed", code: "upstream_error" })
  })

  test("is counted once for all its leftovers", async () => {
    const root = await makeDesk()
    const boxes = await Promise.all(
      Array.from({ length: 2000 }, async (_, index) => {
        const leftover = index % 10 === 0
        const box = await boxNamed(root, String(index).padStart(4, "0"), leftover ? "given_up" : "discarded")
        await writeFile(join(box.at, "item/thing"), "words")
        if (leftover) await link(join(box.at, "item/thing"), join(root, "elsewhere", String(index)))
        return { box, leftover }
      }),
    )
    let listed = 0
    const disk = watched(({ op }) => void (listed += op === "readdir" ? 1 : 0))
    const counts = trashNames(disk, trashOf(root, PLACE))
    const states = []
    for (const { box, leftover } of boxes) {
      if (!leftover) continue
      states.push((await contentOf(disk, box, (await readRecord(disk, box))!, counts)).state)
    }
    expect(states).toEqual(Array(200).fill("leftover"))
    // Each box is read once for the counts, and each leftover once more for what it holds itself.
    expect(listed).toBe(1 + 2 * 2000 + 2 * 200)
  })
})
