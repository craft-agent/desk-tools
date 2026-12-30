import { afterAll, describe, expect, test } from "bun:test"
import { readFile, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { newBox, readyTrash } from "./box"
import { crossed, removals } from "./calls.testing"
import { LOCKED_PAIRS, PAIRS } from "./scenes.testing"
import { realDisk } from "./disk"
import { restore } from "./move"
import {
  factsOf,
  failureOf,
  ITEM,
  itemAt,
  makeDesk,
  PLACE,
  removeDesk,
  removeDesks,
  systemError,
  TABLE_TIMEOUT_MS,
  thingsAt,
  trashOf,
  watched,
} from "./moves.testing"

afterAll(removeDesks, TABLE_TIMEOUT_MS)

describe("a restore that takes its item from a further name", () => {
  test("keeps the copy of the new name that it takes back, since that name would prove nothing", async () => {
    const root = await makeDesk()
    const trash = trashOf(root, PLACE)
    const to = join(root, PLACE, ITEM)
    await readyTrash(realDisk, trash)
    const box = await newBox(realDisk, trash, { ...factsOf(ITEM), kind: "file", reason: "discarded" })
    const second = join(box.at, "second")
    await writeFile(second, "the only copy")
    const disk = watched(async ({ op, path }) => {
      if (op !== "rename" || path !== second) return
      // The call that made `second` removes it right then, as it may once it has seen the file at `to`.
      await rm(second)
      throw systemError("EIO", "at the old name")
    })
    const error = await failureOf(restore(disk, { box, item: await itemAt(second) }, to))
    expect(error).toMatchObject({ code: "upstream_error" })
    const [left] = error.details.lies
    expect(left.at).toContain("/returned-")
    expect(await readFile(join(root, left.at), "utf8")).toBe("the only copy")
    expect(await thingsAt(to)).toEqual([])
  })
})

describe("two calls of our own on one file, one of whose steps fails", () => {
  test.each(Object.keys(LOCKED_PAIRS))(
    "remove nothing: %s",
    async (name) => {
      expect(await removals(LOCKED_PAIRS[name]!, 25, (root) => removeDesk({ root }))).toEqual([])
    },
    TABLE_TIMEOUT_MS,
  )
})

describe("two calls of our own on one file, each held at every step of the other", () => {
  test.each(Object.keys(PAIRS))(
    "lose nothing and say nothing untrue: %s",
    async (name) => {
      const { wrong, runs } = await crossed(PAIRS[name]!, (root) => removeDesk({ root }))

      expect(wrong.slice(0, 12)).toEqual([])
      expect(runs).toBeGreaterThan(20)
    },
    TABLE_TIMEOUT_MS,
  )
})
