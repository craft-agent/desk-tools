import { afterEach, describe, expect, test } from "bun:test"
import { symlink } from "node:fs/promises"
import { join } from "node:path"
import { makeFolders, removeTemporaryFolders } from "../layout/load.testing"
import { inputJsonSchema, outputJsonSchema } from "../tool"
import { undescribed } from "../tool.testing"
import { age, draftsDesk, HIDDEN, list, pathsOf, put, tool, withEntryLimit } from "./read.testing"

afterEach(removeTemporaryFolders)

const SITE = "Projects/Acme/drafts/20260401-site-launch"
const BEDS = "Home/Garden/drafts/20260301-beds"
const NOTES = "drafts/20260101-notes"

/** A draft in each of two projects and one at the root, and one in the hidden project. */
async function threeDrafts() {
  const desk = await draftsDesk()
  await put(desk.root, `${SITE}/plan.md`, 100, 9)
  await put(desk.root, `${SITE}/assets/logo.svg`, 20, 3)
  await put(desk.root, `${SITE}/.DS_Store`, 5000, 0)
  await put(desk.root, `${BEDS}/a`, 7, 40)
  await put(desk.root, `${NOTES}/b`, 1, 100)
  await put(desk.root, "drafts/.DS_Store", 9, 0)
  await put(desk.root, `Projects/${HIDDEN}/drafts/20260401-pitch/c`, 4000, 500)
  return desk
}

const row = (path: string, project: string | null, started: string, idle_days: number, bytes: number, files = 1) => ({
  path,
  project,
  kind: "folder",
  started,
  idle_days,
  bytes,
  files,
})

describe("desk_draft_read list", () => {
  test("lists the drafts of every project seen and of the root once, the last changed first", async () => {
    const { root, file } = await threeDrafts()
    expect(await list(file)).toStrictEqual({
      root,
      idle_after_days: null,
      drafts: [
        row(SITE, "Projects/Acme", "2026-04-01", 3, 120, 2),
        row(BEDS, "Home/Garden", "2026-03-01", 40, 7),
        row(NOTES, null, "2026-01-01", 100, 1),
      ],
      totals: { drafts: 3, files: 4, bytes: 128, misnamed: 0, holds_instructions: 0, incomplete: 0 },
      unread: [],
      unread_total: 0,
      left_out: ["Projects"],
    })
  })

  test("keeps those of one project, or those at the root alone", async () => {
    const { file } = await threeDrafts()
    const acme = await list(file, { project: "acme" })
    expect(pathsOf(acme)).toEqual([SITE])
    expect(acme).not.toHaveProperty("left_out")
    const root = await list(file, { no_project: true })
    expect(pathsOf(root)).toEqual([NOTES])
    expect(root.left_out).toEqual([])
    expect(pathsOf(await list(file, { no_project: false }))).toHaveLength(3)
    await expect(list(file, { project: "Acme", no_project: true })).rejects.toMatchObject({
      code: "invalid_argument",
    })
  })

  test("says that the drafts at the root are closed, and nothing of the inbox", async () => {
    const { file } = await threeDrafts()
    const closed = await list(file, {}, { clearance: "public" })
    expect(closed).toMatchObject({ drafts: [], left_out: ["Projects", "Home", "drafts"] })
    expect((await list(file, { no_project: true }, { clearance: "public" })).left_out).toEqual(["drafts"])
  })

  test("lists what has another form too, and marks it", async () => {
    const { root, file } = await draftsDesk()
    await put(root, "drafts/notes/a", 1)
    await put(root, "drafts/20260230-none/a", 1)
    await put(root, "drafts/loose.md", 2)
    await put(root, "drafts/20260402-loose", 3)
    await symlink("notes", join(root, "drafts", "20260403-link"))
    await put(root, "drafts/.cache/a", 1)
    await put(root, "drafts/Thumbs.db/a", 1)
    const result = await list(file, { sort: "name" })
    expect(result.drafts.map((draft: any) => [draft.path, draft.kind, draft.started, draft.misnamed])).toEqual([
      ["drafts/.cache", "folder", null, true],
      ["drafts/20260230-none", "folder", null, true],
      ["drafts/20260402-loose", "file", "2026-04-02", true],
      ["drafts/20260403-link", "link", "2026-04-03", true],
      ["drafts/loose.md", "file", null, true],
      ["drafts/notes", "folder", null, true],
      ["drafts/Thumbs.db", "folder", null, true],
    ])
    expect(result.totals).toMatchObject({ drafts: 7, misnamed: 7 })
  })

  test("gives no rows and totals of nothing where there are no drafts", async () => {
    const { root, file } = await draftsDesk(["drafts"])
    await age(root, "drafts", 1)
    expect(await list(file)).toMatchObject({ drafts: [], totals: { drafts: 0, files: 0 }, unread: [] })
  })
})

describe("desk_draft_read idle", () => {
  const marked = (result: Record<string, any>) => result.drafts.filter((draft: any) => draft.idle).length

  test("marks nothing idle without a number", async () => {
    const { file } = await threeDrafts()
    const result = await list(file)
    expect(marked(result)).toBe(0)
    expect(result.totals).not.toHaveProperty("idle")
  })

  test("marks by the setting, and keeps every draft", async () => {
    const { file } = await threeDrafts()
    const result = await list(file, {}, { draft_idle_days: 40 })
    expect(result).toMatchObject({ idle_after_days: 40, totals: { drafts: 3, idle: 2 } })
    expect(result.drafts.map((draft: any) => draft.idle)).toEqual([undefined, true, true])
  })

  test("takes the argument over the setting, and keeps those alone", async () => {
    const { file } = await threeDrafts()
    const result = await list(file, { min_idle_days: 41 }, { draft_idle_days: 2 })
    expect(result).toMatchObject({ idle_after_days: 41, totals: { drafts: 1, bytes: 1, files: 1, idle: 1 } })
    expect(pathsOf(result)).toEqual([NOTES])
    expect(pathsOf(await list(file, { min_idle_days: 3 }))).toHaveLength(3)
    expect(pathsOf(await list(file, { min_idle_days: 4 }))).toEqual([BEDS, NOTES])
  })

  test("never counts below 0 for a file from the future", async () => {
    const { root, file } = await draftsDesk()
    await put(root, "drafts/20260401-ahead/a", 1, -30)
    expect((await list(file)).drafts[0].idle_days).toBe(0)
  })

  test("never marks an incomplete draft, and still gives it for min_idle_days", async () => {
    const { root, file } = await draftsDesk()
    await put(root, "drafts/20260401-job/a", 1, 90)
    await put(root, "drafts/20260401-job/b", 1, 90)
    await age(root, "drafts/20260401-job", 90)
    await withEntryLimit(2, async () => {
      const result = await list(file, { min_idle_days: 30 })
      expect(result.drafts).toEqual([expect.objectContaining({ idle_days: 90, files: 1, bytes: 1, incomplete: true })])
      expect(result.drafts[0]).not.toHaveProperty("idle")
      expect(result).toMatchObject({ limit_reached: true, totals: { incomplete: 1, idle: 0 } })
    })
  })

  test("shares one budget among all drafts, and says when it ran out", async () => {
    const { root, file } = await draftsDesk()
    for (const name of ["20260401-a", "20260402-b", "20260403-c"]) await put(root, `drafts/${name}/f`, 1)
    await withEntryLimit(3, async () => {
      const result = await list(file, { sort: "name" })
      expect(result.drafts.map((draft: any) => [draft.files, draft.incomplete])).toEqual([
        [1, undefined],
        [0, true],
      ])
      expect(result).toMatchObject({ limit_reached: true, totals: { drafts: 2, files: 1, incomplete: 1 } })
      const unreached = ["drafts", "Home/Garden/drafts", "Projects/Acme/drafts", "Projects/Ledger/drafts"]
      expect([result.unread, result.unread_total]).toEqual([unreached, unreached.length])
    })
  })
})

describe("desk_draft_read", () => {
  test("describes every argument and every field of a result", () => {
    expect(undescribed(tool)).toEqual([])
  })

  test("has schemas that hold as JSON", async () => {
    expect(tool.id).toBe("desk_draft_read")
    expect([tool.title, tool.toolset, tool.class]).toEqual(["Read the drafts", "work", "read"])
    const input = inputJsonSchema(tool) as any
    for (const [name, property] of Object.entries<any>(input.properties)) {
      if (name !== "method") expect(property.description).toMatch(/^(list|view): /)
    }
    expect((outputJsonSchema(tool) as any).required).toEqual(["root", "idle_after_days", "unread", "unread_total"])
  })

  test("refuses the arguments of another method", async () => {
    const { root, file } = await draftsDesk()
    await makeFolders(root, "drafts")
    await expect(list(file, { path: "drafts/x" })).rejects.toMatchObject({
      code: "invalid_argument",
      message: 'Method list takes no "path".',
    })
    for (const [args, message] of [
      [{ method: "view" }, 'Method view needs "path".'],
      [{ method: "view", path: "drafts/x", sort: "name" }, 'Method view takes no "sort".'],
      [{ method: "view", path: "drafts/x", no_project: false }, 'Method view takes no "no_project".'],
    ] as const) {
      const context = { cwd: "/", options: { layout_file: file } }
      await expect(tool.execute(args, context)).rejects.toMatchObject({ message })
    }
  })
})
