import { afterEach, describe, expect, test } from "bun:test"
import { rm, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { age, list as listDraftsOf, pathsOf as draftPaths, put, withEntryLimit } from "../drafts/read.testing"
import { makeFolders, removeTemporaryFolders } from "../layout/load.testing"
import { undescribed } from "../tool.testing"
import { inboxDesk, LETTER, list, LOOSE, pathsOf, PHOTOS, threeItems, tool, view } from "./read.testing"

afterEach(removeTemporaryFolders)

const item = (path: string, source: string | null, wait_days: number, bytes: number, files = 1) => ({
  path,
  source,
  kind: files > 1 ? "folder" : "file",
  wait_days,
  bytes,
  files,
})

const source = (name: string | null, wait_days: number, bytes: number, files = 1) => ({
  source: name,
  items: 1,
  files,
  bytes,
  wait_days,
})

const withoutItems = (name: string) => ({ source: name, items: 0, files: 0, bytes: 0, wait_days: 0 })

describe("desk_inbox_read list", () => {
  test("lists the items of each source and the loose ones, the one that has waited longest first", async () => {
    const { root, file } = await threeItems()
    expect(await list(file)).toStrictEqual({
      root,
      overdue_after_days: null,
      items: [item(PHOTOS, "chat", 40, 50, 2), item(LETTER, "mail", 9, 100), item(LOOSE, null, 3, 7)],
      totals: { items: 3, files: 4, bytes: 157, holds_instructions: 0, incomplete: 0 },
      sources: [source("chat", 40, 50, 2), source("mail", 9, 100), source(null, 3, 7), withoutItems("web")],
      sources_total: 4,
      unread: [],
      unread_total: 0,
      left_out: [],
    })
  })

  test("names a source without items after the others by name, and the loose items only when there are some", async () => {
    const { root, file } = await inboxDesk(["inbox/zeta", "inbox/Alpha", "inbox/mail"])
    await put(root, "inbox/new/item", 1)
    expect(await list(file)).toMatchObject({
      sources: [source("new", 0, 1), withoutItems("Alpha"), withoutItems("mail"), withoutItems("zeta")],
      sources_total: 4,
    })
    for (const args of [{ no_source: true }, { min_wait_days: 1 }, { source: "zeta" }]) {
      expect(await list(file, args)).toMatchObject({ sources: [], sources_total: 0 })
    }
  })

  test("counts the wait from the oldest file, whatever came since", async () => {
    const { root, file } = await threeItems()
    await put(root, `${PHOTOS}/new`, 1, 0)
    expect((await list(file)).items[0]).toMatchObject({ path: PHOTOS, wait_days: 40, files: 3 })
  })

  test("takes no draft for an item, and no item for a draft", async () => {
    const { file } = await threeItems()
    expect(pathsOf(await list(file)).filter((path) => !path.startsWith("inbox/"))).toEqual([])
    expect(draftPaths(await listDraftsOf(file))).toEqual(["drafts/20260401-job"])
  })

  test("gives nothing for an inbox that is empty or not there", async () => {
    const { root, file } = await inboxDesk()
    const nothing = { items: [], sources: [], sources_total: 0, unread: [], left_out: [] }
    expect(await list(file)).toMatchObject({ ...nothing, totals: { items: 0, files: 0, bytes: 0 } })
    await rm(join(root, "inbox"), { recursive: true })
    expect(await list(file)).toMatchObject(nothing)
    await expect(list(file, { source: "mail" })).rejects.toMatchObject({
      details: { reason: "unknown_source", sources: [] },
    })
  })

  test("passes over the inbox's trash and what the system leaves", async () => {
    const { root, file } = await threeItems()
    await put(root, "inbox/.trash/1/item/a", 1, 900)
    await put(root, "inbox/.DS_Store", 1, 900)
    await put(root, "inbox/mail/Thumbs.db", 1, 900)
    const result = await list(file)
    expect(pathsOf(result)).toEqual([PHOTOS, LETTER, LOOSE])
    expect(result.totals.bytes).toBe(157)
  })

  test("takes a link in place of a source for a loose item, and enters none", async () => {
    const { root, file } = await inboxDesk(["inbox/mail"])
    await put(root, "elsewhere/secret", 1)
    await symlink("../elsewhere", join(root, "inbox/linked"))
    await symlink("../../elsewhere", join(root, "inbox/mail/also"))
    const result = await list(file, { sort: "name" })
    expect(result.items.map((entry: any) => [entry.path, entry.source, entry.kind, entry.files])).toEqual([
      ["inbox/mail/also", "mail", "link", 1],
      ["inbox/linked", null, "link", 1],
    ])
    expect(JSON.stringify(result)).not.toContain("secret")
  })

  test("names an inbox that is a link or a file as unread", async () => {
    const { root, file } = await inboxDesk()
    await put(root, "elsewhere/mail/a", 1)
    for (const replace of [() => symlink("elsewhere", join(root, "inbox")), () => writeFile(join(root, "inbox"), "")]) {
      await rm(join(root, "inbox"), { recursive: true })
      await replace()
      for (const args of [{}, { no_source: true }, { source: "mail" }]) {
        expect(await list(file, args)).toMatchObject({ items: [], unread: ["inbox"], unread_total: 1 })
      }
    }
  })

  test("marks an item that holds instructions, however deep", async () => {
    const { root, file } = await inboxDesk()
    await put(root, "inbox/web/archive/a/b/c/AGENTS.md", 1)
    await put(root, "inbox/CLAUDE.md", 1)
    await put(root, "inbox/web/plain/readme.txt", 1)
    const result = await list(file, { sort: "name" })
    expect(result.items.map((entry: any) => [entry.path, entry.holds_instructions])).toEqual([
      ["inbox/web/archive", true],
      ["inbox/CLAUDE.md", true],
      ["inbox/web/plain", undefined],
    ])
    expect(result.totals).toMatchObject({ items: 3, holds_instructions: 2 })
  })
})

describe("desk_inbox_read list of a source", () => {
  test("takes a source by its name in any case, or the loose items alone", async () => {
    const { file } = await threeItems()
    const mail = await list(file, { source: "MAIL" })
    expect(pathsOf(mail)).toEqual([LETTER])
    expect(mail).toMatchObject({ sources: [source("mail", 9, 100)], totals: { items: 1 }, left_out: [] })
    expect(pathsOf(await list(file, { no_source: true }))).toEqual([LOOSE])
    expect(pathsOf(await list(file, { no_source: false }))).toHaveLength(3)
    expect(pathsOf(await list(file, { source: "web" }))).toEqual([])
    await expect(list(file, { source: "mail", no_source: true })).rejects.toMatchObject({
      code: "invalid_argument",
    })
  })

  test("refuses a source that is not there, the trash among them, and names those that are", async () => {
    const { root, file } = await threeItems()
    await makeFolders(root, "inbox/.trash")
    for (const name of ["fax", ".trash", "loose.pdf", "mail/letter.eml"]) {
      await expect(list(file, { source: name })).rejects.toMatchObject({
        code: "not_found",
        message: `There is no source "${name}" in the inbox.`,
        details: { reason: "unknown_source", sources: ["chat", "mail", "web"], sources_total: 3 },
      })
    }
    const names = Array.from({ length: 60 }, (_, index) => `inbox/s${String(index).padStart(2, "0")}`)
    await makeFolders(root, ...names)
    const refused: any = await list(file, { source: "fax" }).catch((error) => error)
    expect(refused.details.sources).toHaveLength(50)
    expect(refused.details.sources_total).toBe(63)
  })
})

describe("desk_inbox_read overdue", () => {
  const overdue = (result: Record<string, any>) => result.items.map((entry: any) => entry.overdue)

  test("marks nothing without a number", async () => {
    const { file } = await threeItems()
    const result = await list(file)
    expect(overdue(result)).toEqual([undefined, undefined, undefined])
    expect(result.totals).not.toHaveProperty("overdue")
  })

  test("marks by the setting, and by the argument over it", async () => {
    const { file } = await threeItems()
    const set = await list(file, {}, { inbox_wait_days: 9 })
    expect(set).toMatchObject({ overdue_after_days: 9, totals: { items: 3, overdue: 2 } })
    expect(overdue(set)).toEqual([true, true, undefined])
    const asked = await list(file, { min_wait_days: 40 }, { inbox_wait_days: 3 })
    expect(asked).toMatchObject({ overdue_after_days: 40, totals: { items: 1, overdue: 1 }, sources_total: 1 })
    expect(pathsOf(asked)).toEqual([PHOTOS])
    expect(pathsOf(await list(file, { min_wait_days: 10 }))).toEqual([PHOTOS])
    expect(await list(file, {}, { draft_idle_days: 1 })).toMatchObject({ overdue_after_days: null })
  })

  test("keeps an incomplete item for min_wait_days, and marks it only where a file of it was read", async () => {
    const { root, file } = await inboxDesk()
    await put(root, "inbox/mail/old/1", 1, 90)
    await put(root, "inbox/mail/old/2", 1, 90)
    await age(root, "inbox/mail/old", 90)
    for (const [entries, files, overdue] of [
      [1, 0, undefined],
      [2, 1, true],
    ] as const) {
      await withEntryLimit(entries, async () => {
        const result = await list(file, { min_wait_days: 30 })
        expect(result.items).toEqual([expect.objectContaining({ wait_days: 90, files, incomplete: true })])
        expect(result.items[0].overdue).toBe(overdue)
        expect(result.totals).toMatchObject({ items: 1, incomplete: 1, overdue: files })
        expect(await view(file, "inbox/mail/old", {}, { inbox_wait_days: 30 })).toMatchObject({ files })
        expect((await view(file, "inbox/mail/old", {}, { inbox_wait_days: 30 })).overdue).toBe(overdue)
      })
    }
  })
})

describe("desk_inbox_read", () => {
  test("is a read of work that describes every argument and every field", () => {
    expect([tool.id, tool.title, tool.toolset, tool.class]).toEqual([
      "desk_inbox_read",
      "Read the inbox",
      "work",
      "read",
    ])
    expect(undescribed(tool)).toEqual([])
  })
})
