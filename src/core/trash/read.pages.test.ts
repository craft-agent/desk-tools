import { afterEach, describe, expect, test } from "bun:test"
import { READ_LIMITS } from "../items/walk"
import { removeTemporaryFolders } from "../layout/load.testing"
import { ACME, box, draftsDesk, fromsOf, list, recordOf, withEntryLimit } from "./read.testing"

afterEach(removeTemporaryFolders)

/** Boxes that ages, sizes and ways put in different orders. */
async function mixedTrash() {
  const desk = await draftsDesk()
  await box(desk.root, "", 1, recordOf("drafts/c", { bytes: 10 }, 5))
  await box(desk.root, ACME, 2, recordOf("b", { bytes: 30 }, 1))
  await box(desk.root, "inbox", 3, recordOf("a", { bytes: 20 }, 9))
  return desk
}

const PATHS = { c: "drafts/c", b: `${ACME}/b`, a: "inbox/a" }

const ORDERS = {
  recent: ["b", "c", "a"],
  oldest: ["a", "c", "b"],
  size: ["b", "a", "c"],
  name: ["c", "a", "b"],
} as const

const pathsIn = (order: readonly (keyof typeof PATHS)[]) => order.map((key) => PATHS[key])

describe("desk_trash_read list in an order", () => {
  test.each(Object.entries(ORDERS))("sorts by %s, whole and page by page", async (sort, order) => {
    const { file } = await mixedTrash()
    expect(fromsOf(await list(file, { sort }))).toEqual(pathsIn(order))
    const paged: string[] = []
    let cursor: string | undefined
    do {
      const page: Record<string, any> = await list(file, { sort, limit: 1, cursor })
      paged.push(...fromsOf(page))
      expect(page.totals).toMatchObject({ entries: 3, bytes: 60 })
      cursor = page.cursor
    } while (cursor !== undefined)
    expect(paged).toEqual(pathsIn(order))
  })

  test("takes recent for the default and refuses a cursor of another read", async () => {
    const { file } = await mixedTrash()
    const first = await list(file, { limit: 2 })
    expect(fromsOf(first)).toEqual(pathsIn(["b", "c"]))
    for (const args of [{ sort: "size" }, { project: "Acme" }, { no_project: true }, { min_days: 1 }]) {
      await expect(list(file, { ...args, cursor: first.cursor })).rejects.toMatchObject({ code: "invalid_argument" })
    }
  })

  test("sums numbers too large to add up exactly as the most that can be said", async () => {
    const { root, file } = await draftsDesk()
    for (const nth of [1, 2]) await box(root, "", nth, recordOf("drafts/x", { bytes: Number.MAX_SAFE_INTEGER }))
    expect((await list(file)).totals.bytes).toBe(Number.MAX_SAFE_INTEGER)
  })
})

describe("desk_trash_read list at its limits", () => {
  test.each([1, 70])("counts one box as one entry, and stops after %i of them", async (limit) => {
    const { root, file } = await draftsDesk()
    for (let nth = 0; nth < 80; nth += 1) await box(root, "", nth, recordOf("drafts/x"))
    await box(root, ACME, 1, recordOf("y"))
    await withEntryLimit(limit, async () => {
      const result = await list(file, { limit: 200 })
      // The trash it ends in and every one after it, whether or not something lies there.
      const unreached = [".trash", "Home/Garden/.trash", "inbox/.trash", `${ACME}/.trash`, "Projects/Ledger/.trash"]
      expect(result).toMatchObject({ limit_reached: true, unread: unreached, unread_total: 5 })
      expect(result.entries).toHaveLength(limit)
    })
    await withEntryLimit(81, async () => {
      const whole = await list(file)
      expect(whole).toMatchObject({ totals: { entries: 81 }, unread: [] })
      expect(whole).not.toHaveProperty("limit_reached")
    })
  })

  test("stops at the time a read may take", async () => {
    const { file } = await mixedTrash()
    const ms = READ_LIMITS.ms
    READ_LIMITS.ms = 0
    try {
      expect(await list(file)).toMatchObject({ entries: [], limit_reached: true })
    } finally {
      READ_LIMITS.ms = ms
    }
  })
})
