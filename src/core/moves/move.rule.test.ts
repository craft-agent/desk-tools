import { afterAll, describe, expect, test } from "bun:test"
import { writeFile } from "node:fs/promises"
import { join, sep } from "node:path"
import { ended, type Ended } from "./calls.testing"
import { replace, restore } from "./move"
import {
  DESTINATION,
  ITEM,
  itemAt,
  lockless,
  makeDesk,
  OTHER_PLACE,
  PLACE,
  removeDesk,
  removeDesks,
  REPLACE_FACTS,
  signal,
  systemError,
  TABLE_TIMEOUT_MS,
  thingsAt,
  trashOf,
  watched,
} from "./moves.testing"

afterAll(removeDesks, TABLE_TIMEOUT_MS)

/**
 * A replacement fails to make its new name. A restore of the box that it has set
 * the old file aside in starts as it takes that file back, stands before its
 * `failing` step until the replacement is about to remove its copy, and then
 * fails there. Resolves with whether both files, the item's and the replaced
 * one, are still to be had.
 */
async function meeting(failing: number): Promise<{ had: boolean; reached: boolean }> {
  const root = await makeDesk()
  const at = join(root, PLACE, ITEM)
  const to = join(root, OTHER_PLACE, DESTINATION)
  const contents = ["the item's own text", "the text that is replaced"] as const
  await writeFile(at, contents[0])
  await writeFile(to, contents[1])
  const aside = trashOf(root, OTHER_PLACE)
  const [stands, goesOn] = [signal(), signal()]
  let other: Promise<Ended> | undefined
  let reached = false
  const first = watched(async ({ op, path }) => {
    if (op === "link" && path === at && (await thingsAt(to)).length === 0) throw systemError("EIO", "the new name")
    const inAside = path.startsWith(aside.at) && path.endsWith(`${sep}thing`)
    if (!other && (op === "rename" || op === "link") && inAside) {
      const box = { trash: aside, at: join(path, "../..") }
      let steps = 0
      const disk = watched(async () => {
        if ((steps += 1) !== failing) return
        reached = true
        stands.done()
        await goesOn.promise
        throw systemError("EIO", "the failing step")
      })
      other = ended(restore(lockless(disk), { box, item: await itemAt(path) }, to))
      await Promise.race([stands.promise, other])
    }
    if (other && op === "unlink" && inAside) {
      goesOn.done()
      await other
    }
  })
  const trashes = [trashOf(root, PLACE), aside] as const
  await ended(replace(lockless(first), await itemAt(at), await itemAt(to), ...trashes, REPLACE_FACTS))
  goesOn.done()
  await other
  const things = await thingsAt(root)
  const had = contents.every((content) => things.some((thing) => thing.content === content))
  await removeDesk({ root })
  return { had, reached }
}

describe("a replacement and a restore of the box that it has just made, without a lock", () => {
  test(
    "keep both files, whichever step of the restore fails",
    async () => {
      const lost: number[] = []
      let failing = 1
      for (; (await meeting(failing)).reached; failing += 1) if (!(await meeting(failing)).had) lost.push(failing)
      expect(lost).toEqual([])
      expect(failing).toBeGreaterThan(15)
    },
    TABLE_TIMEOUT_MS,
  )
})
