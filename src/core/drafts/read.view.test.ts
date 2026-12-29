import { afterEach, describe, expect, test } from "bun:test"
import { symlink } from "node:fs/promises"
import { join } from "node:path"
import { foldsCase, removeTemporaryFolders } from "../layout/load.testing"
import { age, draftsDesk, put, view, withEntryLimit } from "./read.testing"

afterEach(removeTemporaryFolders)

const DRAFT = "Projects/Acme/drafts/20260401-site"

async function siteDraft() {
  const desk = await draftsDesk()
  await put(desk.root, `${DRAFT}/b.md`, 5, 20)
  await put(desk.root, `${DRAFT}/a/one/deep.bin`, 900, 30)
  await put(desk.root, `${DRAFT}/a/small`, 1, 8)
  await put(desk.root, `${DRAFT}/C/c`, 50, 40)
  return desk
}

const at = (path: string) => `${DRAFT}/${path}`
const file = (path: string, bytes: number) => ({ path: at(path), kind: "file", bytes })
const folder = (path: string, bytes: number, files: number) => ({ path: at(path), kind: "folder", bytes, files })

describe("desk_draft_read view", () => {
  test("says what a draft is, its tree to a depth of 2 and its largest files", async () => {
    const desk = await siteDraft()
    const result = await view(desk.file, DRAFT)
    expect(result).toStrictEqual({
      root: desk.root,
      path: DRAFT,
      project: "Projects/Acme",
      kind: "folder",
      started: "2026-04-01",
      idle_days: 8,
      bytes: 956,
      files: 4,
      changed: expect.any(String),
      idle_after_days: null,
      tree: [
        folder("a", 901, 2),
        folder("a/one", 900, 1),
        file("a/small", 1),
        file("b.md", 5),
        folder("C", 50, 1),
        file("C/c", 50),
      ],
      tree_total: 6,
      largest: [
        { path: at("a/one/deep.bin"), bytes: 900 },
        { path: at("C/c"), bytes: 50 },
        { path: at("b.md"), bytes: 5 },
        { path: at("a/small"), bytes: 1 },
      ],
      links_cut: [],
      links_cut_total: 0,
      git_ties: [],
      git_ties_total: 0,
      instruction_files: [],
      instruction_files_total: 0,
      unread: [],
      unread_total: 0,
    })
    const days = (Date.now() - Date.parse(result.changed)) / (24 * 60 * 60 * 1000)
    expect(Math.floor(days)).toBe(8)
    expect(result.changed).toMatch(/[+-]\d{2}:\d{2}$/)
  })

  test("shows as many levels as asked for", async () => {
    const desk = await siteDraft()
    const top = await view(desk.file, DRAFT, { depth: 1 })
    expect(top.tree).toEqual([folder("a", 901, 2), file("b.md", 5), folder("C", 50, 1)])
    expect(top).toMatchObject({ tree_total: 3, files: 4 })
    expect((await view(desk.file, DRAFT, { depth: 8 })).tree_total).toBe(7)
    for (const depth of [0, 9]) {
      await expect(view(desk.file, DRAFT, { depth })).rejects.toMatchObject({ code: "invalid_argument" })
    }
  })

  test("marks idle by the setting", async () => {
    const desk = await siteDraft()
    expect(await view(desk.file, DRAFT, {}, { draft_idle_days: 8 })).toMatchObject({ idle_after_days: 8, idle: true })
    expect(await view(desk.file, DRAFT, {}, { draft_idle_days: 9 })).not.toHaveProperty("idle")
  })

  test("cuts a tree to 200 entries, the upper levels first and then the larger, and names 10 files", async () => {
    const desk = await draftsDesk()
    const names = Array.from({ length: 250 }, (_, index) => String(index).padStart(3, "0"))
    for (const name of names) await put(desk.root, `drafts/x/sub/${name}`, Number(name) + 1)
    await put(desk.root, "drafts/x/top", 1)
    const result = await view(desk.file, "drafts/x")
    expect(result.tree_total).toBe(252)
    expect(result.tree.map(({ path }: any) => path)).toEqual([
      "drafts/x/sub",
      ...names.slice(52).map((name) => `drafts/x/sub/${name}`),
      "drafts/x/top",
    ])
    expect(result.tree).toHaveLength(200)
    expect(result.largest.map(({ bytes }: any) => bytes)).toEqual([250, 249, 248, 247, 246, 245, 244, 243, 242, 241])
  })

  test("views a loose file and a link as themselves", async () => {
    const desk = await draftsDesk()
    await put(desk.root, "drafts/loose.md", 12, 2)
    await symlink("../Projects", join(desk.root, "drafts/link"))
    expect(await view(desk.file, "drafts/loose.md")).toMatchObject({
      kind: "file",
      bytes: 12,
      files: 1,
      idle_days: 2,
      misnamed: true,
      tree: [],
      tree_total: 0,
      largest: [],
    })
    expect(await view(desk.file, "drafts/link")).toMatchObject({
      kind: "link",
      tree: [],
      links_cut: ["drafts/link"],
    })
  })

  test("says that the walk ended at its limit", async () => {
    const desk = await siteDraft()
    await age(desk.root, DRAFT, 50)
    await withEntryLimit(1, async () => {
      expect(await view(desk.file, DRAFT, {}, { draft_idle_days: 1 })).toMatchObject({
        incomplete: true,
        limit_reached: true,
        files: 0,
        tree: [],
      })
    })
  })

  test("gives the path as the desk and the disk spell it", async () => {
    const desk = await siteDraft()
    const path = "projects/ACME/Drafts/20260401-site"
    expect((await view(desk.file, path)).path).toBe(DRAFT)
    const other = view(desk.file, `${DRAFT.slice(0, -4)}SITE`)
    if (!(await foldsCase(desk.root))) {
      await expect(other).rejects.toMatchObject({ code: "not_found" })
      return
    }
    expect(await other).toMatchObject({ path: DRAFT, started: "2026-04-01" })
    expect((await other).tree[0].path).toBe(at("a"))
    expect(await other).not.toHaveProperty("misnamed")
  })
})
