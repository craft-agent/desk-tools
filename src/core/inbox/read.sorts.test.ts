import { afterEach, describe, expect, test } from "bun:test"
import { age, list as listDrafts, put } from "../drafts/read.testing"
import { removeTemporaryFolders } from "../layout/load.testing"
import { inboxDesk, list, pathsOf } from "./read.testing"

afterEach(removeTemporaryFolders)

const PATHS = {
  c: "inbox/mail/c",
  d: "inbox/mail/d",
  b: "inbox/chat/b",
  loose: "inbox/a-loose",
  e: "inbox/chat/e",
}

/** Items that sizes, waits, names and sources put in different orders; two share their size and time. */
async function mixedInbox() {
  const desk = await inboxDesk()
  const now = Math.floor(Date.now() / 1000)
  const items: [keyof typeof PATHS, number, number][] = [
    ["c", 30, 5],
    ["d", 10, 1],
    ["b", 40, 9],
    ["loose", 20, 3],
    ["e", 30, 5],
  ]
  for (const [key, bytes, days] of items) {
    await put(desk.root, PATHS[key], bytes)
    await age(desk.root, PATHS[key], days, now)
  }
  return desk
}

const ORDERS = {
  oldest: ["b", "e", "c", "loose", "d"],
  recent: ["d", "loose", "e", "c", "b"],
  size: ["b", "e", "c", "loose", "d"],
  name: ["loose", "b", "c", "d", "e"],
  source: ["b", "e", "c", "d", "loose"],
} as const

const pathsIn = (order: readonly (keyof typeof PATHS)[]) => order.map((key) => PATHS[key])

/** Every page of a list, one row after another, with what each page said of all that matched. */
async function allPages(file: string, args: Record<string, unknown>) {
  const paths: string[] = []
  const summaries: unknown[] = []
  let cursor: string | undefined
  do {
    const page: Record<string, any> = await list(file, { ...args, cursor })
    paths.push(...pathsOf(page))
    summaries.push({ totals: page.totals, sources: page.sources, sources_total: page.sources_total })
    cursor = page.cursor
  } while (cursor !== undefined)
  return { paths, summaries }
}

describe("desk_inbox_read list in an order", () => {
  test.each(Object.entries(ORDERS))("sorts by %s, whole and page by page", async (sort, order) => {
    const { file } = await mixedInbox()
    expect(pathsOf(await list(file, { sort }))).toEqual(pathsIn(order))
    for (const limit of [1, 2]) {
      expect((await allPages(file, { sort, limit })).paths).toEqual(pathsIn(order))
    }
  })

  test("takes oldest for the default", async () => {
    const { file } = await mixedInbox()
    expect(pathsOf(await list(file))).toEqual(pathsIn(ORDERS.oldest))
  })

  test("sums every source over all that matched, on every page", async () => {
    const { file } = await mixedInbox()
    const { summaries } = await allPages(file, { limit: 2, min_wait_days: 3 })
    const summary = {
      totals: { items: 4, files: 4, bytes: 120, holds_instructions: 0, incomplete: 0, overdue: 4 },
      sources: [
        { source: "chat", items: 2, files: 2, bytes: 70, wait_days: 9 },
        { source: "mail", items: 1, files: 1, bytes: 30, wait_days: 5 },
        { source: null, items: 1, files: 1, bytes: 20, wait_days: 3 },
      ],
      sources_total: 3,
    }
    expect(summaries).toEqual([summary, summary])
  })

  test("names at most 50 sources, the longest waiting first and the loose ones after those of the same wait", async () => {
    const { root, file } = await inboxDesk()
    const names = Array.from({ length: 55 }, (_, index) => `s${String(index).padStart(2, "0")}`)
    for (const name of names) await put(root, `inbox/${name}/item`, 1, 2)
    await put(root, "inbox/zz/item", 1, 8)
    await put(root, "inbox/loose", 1, 2)
    const result = await list(file)
    expect(result.sources_total).toBe(57)
    expect(result.sources.map((entry: any) => entry.source)).toEqual(["zz", ...names.slice(0, 49)])
    const all = await list(file, { sort: "source", limit: 200 })
    expect(all.items.at(-1).path).toBe("inbox/loose")
  })

  test("refuses a cursor of another read, one of the drafts among them", async () => {
    const { root, file } = await mixedInbox()
    await put(root, "drafts/a/f", 1)
    await put(root, "drafts/b/f", 1)
    const { cursor } = await list(file, { limit: 1 })
    const stale = { code: "invalid_argument" }
    for (const args of [{ sort: "name" }, { source: "mail" }, { no_source: true }, { min_wait_days: 1 }]) {
      await expect(list(file, { ...args, cursor })).rejects.toMatchObject(stale)
    }
    expect(pathsOf(await list(file, { sort: "oldest", cursor }))).toHaveLength(4)

    const ofDrafts = await listDrafts(file, { sort: "name", limit: 1 })
    expect(ofDrafts.cursor).toBeString()
    await expect(list(file, { sort: "name", cursor: ofDrafts.cursor })).rejects.toMatchObject(stale)
  })
})
