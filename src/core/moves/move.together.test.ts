import { afterAll, describe, expect, test } from "bun:test"
import { writeFile } from "node:fs/promises"
import { join, sep } from "node:path"
import { ended, judge, type Ended } from "./calls.testing"
import { LOCKED_PAIRS, pairOn, type Pair } from "./scenes.testing"
import { realDisk } from "./disk"
import { replace, restore } from "./move"
import {
  allBoxes,
  bothTrashes,
  DESTINATION,
  ITEM,
  itemAt,
  makeDesk,
  OTHER_PLACE,
  PLACE,
  removeDesk,
  removeDesks,
  REPLACE_FACTS,
  systemError,
  TABLE_TIMEOUT_MS,
  thingsAt,
  trashOf,
  watched,
} from "./moves.testing"

afterAll(removeDesks, TABLE_TIMEOUT_MS)

/** Both calls took their turn: one that failed found the desk changed, and did not give up waiting. */
async function checked(pair: Pair, ends: Ended[]): Promise<void> {
  expect(await judge(pair, ends)).toEqual([])
  expect(ends.some(({ result }) => result)).toBe(true)
  expect(ends.flatMap(({ error }) => (error ? [error.code] : []))).not.toContain("upstream_error")
  await removeDesk(pair)
}

describe("two of our calls started at once", () => {
  test.each(Object.keys(LOCKED_PAIRS))("both end well in one process: %s", async (name) => {
    for (const order of [
      [0, 1],
      [1, 0],
    ]) {
      const pair = await pairOn(LOCKED_PAIRS[name]!)
      const ends: Ended[] = []
      await Promise.all(order.map(async (index) => (ends[index] = await ended(pair.calls[index]!.run(realDisk)))))
      await checked(pair, ends)
    }
  })
})

describe("a restore of the box that a replacement has just made", () => {
  // Without the lock this loses the replaced file: the restore takes the new name before the replacement puts the old
  // file back there, and both then give up the name in the box.
  test("waits for the replacement, which then takes back its own steps", async () => {
    const root = await makeDesk()
    const at = join(root, PLACE, ITEM)
    const to = join(root, OTHER_PLACE, DESTINATION)
    await writeFile(at, "the item's own text")
    await writeFile(to, "the text that is replaced")
    let restoring: Promise<Ended> | undefined
    const failing = watched(async ({ op, path }) => {
      if (op === "link" && path === at && (await thingsAt(to)).length === 0) throw systemError("EIO", "the new name")
      if (op !== "link" || !path.startsWith(trashOf(root, OTHER_PLACE).at) || !path.endsWith(`${sep}thing`)) return
      const box = { trash: trashOf(root, OTHER_PLACE), at: join(path, "../..") }
      const disk = watched((coming) => {
        if (coming.op === "rename" && coming.path === path) throw systemError("EIO", "the name in the box")
      })
      restoring = ended(restore(disk, { box, item: await itemAt(path) }, to))
    })
    const run = replace(failing, await itemAt(at), await itemAt(to), ...bothTrashes(root), REPLACE_FACTS)
    expect(await ended(run)).toMatchObject({ error: { code: "upstream_error" } })
    expect(await restoring).toMatchObject({ error: { code: "stale" } })
    expect((await thingsAt(to))[0]).toMatchObject({ content: "the text that is replaced" })
    expect((await thingsAt(at))[0]).toMatchObject({ content: "the item's own text" })
    expect(await allBoxes(root)).toEqual([])
  })
})
