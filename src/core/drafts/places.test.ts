import { afterEach, describe, expect, test } from "bun:test"
import { symlink } from "node:fs/promises"
import { join } from "node:path"
import { openAs } from "../layout/desk.testing"
import { removeTemporaryFolders } from "../layout/load.testing"
import { draftAt, draftEntries, draftsFolders, type DraftScope } from "./places"
import { draftsDesk, put } from "./read.testing"

afterEach(removeTemporaryFolders)

describe("draftsFolders", () => {
  test("has one for each project seen and one at the root", async () => {
    const { root, file } = await draftsDesk()
    const { folders, areas } = await draftsFolders(await openAs(file), {})
    expect(folders.map(({ path, project }) => [path, project])).toEqual([
      ["drafts", null],
      ["Projects/Acme/drafts", "Projects/Acme"],
      ["Projects/Ledger/drafts", "Projects/Ledger"],
      ["Home/Garden/drafts", "Home/Garden"],
    ])
    expect(folders[1]!.at).toBe(join(root, "Projects", "Acme", "drafts"))
    expect(areas).toHaveLength(2)
  })

  test("has one for one project, or for the root alone", async () => {
    const { file } = await draftsDesk()
    const desk = await openAs(file)
    const paths = async (scope: DraftScope) => (await draftsFolders(desk, scope)).folders.map(({ path }) => path)
    expect(await paths({ project: "Garden" })).toEqual(["Home/Garden/drafts"])
    expect(await paths({ rootOnly: true })).toEqual(["drafts"])
    const narrow = await openAs(file, { clearance: "public" })
    expect((await draftsFolders(narrow, { rootOnly: true })).folders).toEqual([])
  })
})

describe("draftEntries", () => {
  const folderAt = (root: string, path: string) => ({ path, at: join(root, path), project: null })

  test("has every entry but what the system leaves, with what its name says", async () => {
    const { root } = await draftsDesk()
    await put(root, "drafts/20260401-job/a", 1)
    await put(root, "drafts/loose", 1)
    await put(root, "drafts/.DS_Store", 1)
    await put(root, "drafts/desktop.ini/a", 1)
    expect(await draftEntries(folderAt(root, "drafts"))).toEqual([
      {
        path: "drafts/20260401-job",
        at: join(root, "drafts/20260401-job"),
        project: null,
        name: "20260401-job",
        draft: { started: "2026-04-01", job: "job" },
      },
      expect.objectContaining({ name: "desktop.ini", draft: undefined }),
      expect.objectContaining({ name: "loose", draft: undefined }),
    ])
  })

  test("has none where the folder is not there, and does not enter a link or a file", async () => {
    const { root } = await draftsDesk(["real"])
    await symlink("real", join(root, "linked"))
    await put(root, "file", 1)
    expect(await draftEntries(folderAt(root, "drafts"))).toEqual([])
    expect(await draftEntries(folderAt(root, "file/drafts"))).toEqual([])
    expect(await draftEntries(folderAt(root, "linked"))).toBe("unread")
    expect(await draftEntries(folderAt(root, "file"))).toBe("unread")
    await expect(draftEntries(folderAt(root, "real"), AbortSignal.abort())).rejects.toMatchObject({
      name: "AbortError",
    })
  })
})

describe("draftAt", () => {
  test("spells a path as the desk does, whether or not anything is there", async () => {
    const { root, file } = await draftsDesk()
    const desk = await openAs(file)
    expect(await draftAt(desk, "home/GARDEN/Drafts/New")).toEqual({
      path: "Home/Garden/drafts/New",
      at: join(root, "Home/Garden/drafts/New"),
      project: "Home/Garden",
      name: "New",
      draft: undefined,
    })
    expect(await draftAt(desk, "DRAFTS/x")).toMatchObject({ path: "drafts/x", project: null })
  })
})
