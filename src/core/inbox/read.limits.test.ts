import { afterEach, describe, expect, test } from "bun:test"
import { symlink } from "node:fs/promises"
import { join } from "node:path"
import { put, withEntryLimit } from "../drafts/read.testing"
import { makeFolders, removeTemporaryFolders } from "../layout/load.testing"
import { inboxDesk, list, pathsOf, view } from "./read.testing"

afterEach(removeTemporaryFolders)

/** A name of 250 bytes, close to the longest a volume holds. */
const long = (start: string) => start.padEnd(250, "x")

const bytesOf = (paths: string[]) => paths.reduce((sum, path) => sum + Buffer.byteLength(path), 0)

describe("desk_inbox_read with a spent budget", () => {
  test("looks at no further item, and leaves what it did not look at out of every number", async () => {
    const { root, file } = await inboxDesk()
    for (const path of ["mail/a", "mail/b", "mail/c", "web/d"]) await put(root, `inbox/${path}/f`, 1)
    await withEntryLimit(3, async () => {
      const result = await list(file, { sort: "name" })
      expect(pathsOf(result)).toEqual(["inbox/mail/a", "inbox/mail/b"])
      expect(result).toMatchObject({
        limit_reached: true,
        totals: { items: 2, files: 1, incomplete: 1 },
        sources: [{ source: "mail", items: 2, files: 1 }],
        sources_total: 1,
        unread: ["inbox/mail", "inbox/web"],
        unread_total: 2,
      })
    })
  })

  test("names the sources that it did not reach where the loose items took the budget", async () => {
    const { root, file } = await inboxDesk()
    for (const path of ["a", "b", "mail/c", "web/d"]) await put(root, `inbox/${path}`, 1)
    await withEntryLimit(1, async () => {
      const result = await list(file)
      expect(pathsOf(result)).toEqual(["inbox/a"])
      expect(result).toMatchObject({ limit_reached: true, unread: ["inbox", "inbox/mail", "inbox/web"] })
    })
  })

  test("says nothing of a limit where the budget is just enough, also with an empty source after", async () => {
    const { root, file } = await inboxDesk(["inbox/web"])
    await put(root, "inbox/mail/a/f", 1)
    await withEntryLimit(2, async () => {
      const result = await list(file)
      expect(result).not.toHaveProperty("limit_reached")
      expect(result.sources.map((entry: any) => [entry.source, entry.items])).toEqual([
        ["mail", 1],
        ["web", 0],
      ])
    })
    await withEntryLimit(0, async () => {
      expect(await list(file)).toMatchObject({ items: [], sources: [], limit_reached: true })
    })
  })
})

describe("desk_inbox_read on long names", () => {
  const DUMP = "inbox/web/dump"

  test("bounds the text of the tree, keeping the start of the order it is cut in", async () => {
    const { root, file } = await inboxDesk()
    const folder = `${DUMP}/${long("d")}`
    const names = Array.from({ length: 199 }, (_, index) => long(`f${String(index).padStart(3, "0")}`))
    await makeFolders(root, folder)
    for (const name of names) await put(root, `${folder}/${name}`, 1)
    const result = await view(file, DUMP)
    const shown: string[] = result.tree.map(({ path }: any) => path)
    const kept = shown.length - 1
    expect(result.tree_total).toBe(200)
    expect(shown).toEqual([folder, ...names.slice(0, kept).map((name) => `${folder}/${name}`)])
    expect(bytesOf(shown)).toBeLessThanOrEqual(64 * 1024)
    expect(bytesOf([...shown, `${folder}/${names[kept]}`])).toBeGreaterThan(64 * 1024)
  })

  test("bounds the text of every other list of paths, and counts them all", async () => {
    const { root, file } = await inboxDesk()
    const folder = `${DUMP}/${long("d")}`
    await makeFolders(root, folder)
    for (let index = 0; index < 60; index += 1) {
      await symlink("../../../..", join(root, folder, long(`l${String(index).padStart(2, "0")}`)))
    }
    const result = await view(file, DUMP, { depth: 1 })
    expect(result.links_cut_total).toBe(60)
    expect(result.links_cut.length).toBeLessThan(50)
    expect(bytesOf(result.links_cut)).toBeLessThanOrEqual(16 * 1024)
    expect(result.links_cut[0]).toBe(`${folder}/${long("l00")}`)
  })
})
