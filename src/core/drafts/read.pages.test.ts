import { afterEach, describe, expect, test } from "bun:test"
import { rm } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders } from "../layout/load.testing"
import { age, draftsDesk, list, pathsOf, put } from "./read.testing"

afterEach(removeTemporaryFolders)

/** Drafts that sizes, ages, names and days put in different orders; two share their size and time. */
async function mixedDrafts() {
  const desk = await draftsDesk()
  const now = Math.floor(Date.now() / 1000)
  const drafts: [string, number, number][] = [
    ["drafts/20260301-c", 30, 5],
    ["drafts/20260101-d", 10, 1],
    ["Projects/Acme/drafts/20260201-b", 40, 9],
    ["Home/Garden/drafts/Alpha", 20, 3],
    ["Home/Garden/drafts/20260401-a", 30, 5],
  ]
  for (const [path, bytes, days] of drafts) {
    await put(desk.root, `${path}/f`, bytes)
    await age(desk.root, `${path}/f`, days, now)
  }
  return desk
}

const PATHS = {
  c: "drafts/20260301-c",
  d: "drafts/20260101-d",
  b: "Projects/Acme/drafts/20260201-b",
  alpha: "Home/Garden/drafts/Alpha",
  a: "Home/Garden/drafts/20260401-a",
}

const ORDERS = {
  recent: ["d", "alpha", "c", "a", "b"],
  idle: ["b", "c", "a", "alpha", "d"],
  size: ["b", "c", "a", "alpha", "d"],
  name: ["d", "b", "c", "a", "alpha"],
  started: ["d", "b", "c", "a", "alpha"],
} as const

const pathsIn = (order: readonly (keyof typeof PATHS)[]) => order.map((key) => PATHS[key])

/** Every page of a list, one row after another, with the totals each page gave. */
async function allPages(file: string, args: Record<string, unknown>) {
  const paths: string[] = []
  const totals: unknown[] = []
  let cursor: string | undefined
  do {
    const page: Record<string, any> = await list(file, { ...args, cursor })
    paths.push(...pathsOf(page))
    totals.push(page.totals)
    cursor = page.cursor
  } while (cursor !== undefined)
  return { paths, totals }
}

const stale = { code: "invalid_argument", message: "This cursor does not continue this read. Start again without it." }

describe("desk_draft_read list in an order", () => {
  test.each(Object.entries(ORDERS))("sorts by %s, whole and page by page", async (sort, order) => {
    const { file } = await mixedDrafts()
    expect(pathsOf(await list(file, { sort }))).toEqual(pathsIn(order))
    for (const limit of [1, 2]) {
      expect((await allPages(file, { sort, limit })).paths).toEqual(pathsIn(order))
    }
  })

  test("takes recent for the default", async () => {
    const { file } = await mixedDrafts()
    expect(pathsOf(await list(file))).toEqual(pathsOf(await list(file, { sort: "recent" })))
    expect(pathsOf(await list(file, { limit: 2 }))).toEqual([PATHS.d, PATHS.alpha])
    expect(pathsOf(await list(file, { sort: "idle", limit: 1 }))).toEqual([PATHS.b])
    const { cursor } = await list(file, { limit: 2 })
    expect(pathsOf(await list(file, { sort: "recent", cursor }))).toHaveLength(3)
  })

  test("counts all that matched on every page", async () => {
    const { file } = await mixedDrafts()
    const { totals } = await allPages(file, { limit: 2, min_idle_days: 3 })
    const expected = { drafts: 4, files: 4, bytes: 120, misnamed: 1, holds_instructions: 0, incomplete: 0, idle: 4 }
    expect(totals).toEqual([expected, expected])
  })

  test("goes on after the last row although rows came and went", async () => {
    const { root, file } = await mixedDrafts()
    const first = await list(file, { sort: "name", limit: 2 })
    expect(pathsOf(first)).toEqual(pathsIn(["d", "b"]))
    await rm(join(root, PATHS.b), { recursive: true })
    await rm(join(root, PATHS.d), { recursive: true })
    await put(root, "drafts/20260102-before/f", 1)
    await put(root, "drafts/20260501-after/f", 1)
    const next = await list(file, { sort: "name", limit: 2, cursor: first.cursor })
    expect(pathsOf(next)).toEqual(pathsIn(["c", "a"]))
    expect(next.totals.drafts).toBe(5)
    const last = await list(file, { sort: "name", cursor: next.cursor })
    expect(pathsOf(last)).toEqual(["drafts/20260501-after", PATHS.alpha])
    expect(last).not.toHaveProperty("cursor")
  })

  test("refuses a cursor of another read, before the desk is looked at", async () => {
    const { file } = await mixedDrafts()
    const { cursor } = await list(file, { limit: 1 })
    for (const args of [{ sort: "name" }, { project: "Acme" }, { no_project: true }, { min_idle_days: 1 }]) {
      await expect(list(file, { ...args, cursor })).rejects.toMatchObject(stale)
    }
    await expect(list(join(file, "none"), { cursor: "broken" })).rejects.toMatchObject(stale)
  })

  test("takes 1 to 200 rows", async () => {
    const { file } = await mixedDrafts()
    expect((await list(file, { limit: 200 })).drafts).toHaveLength(5)
    for (const limit of [0, 201, 1.5]) {
      await expect(list(file, { limit })).rejects.toMatchObject({ code: "invalid_argument" })
    }
  })
})
