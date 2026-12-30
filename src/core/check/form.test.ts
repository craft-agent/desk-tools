import { afterEach, describe, expect, test } from "bun:test"
import { symlink } from "node:fs/promises"
import { join } from "node:path"
import { deskOf, foldsCase, removeTemporaryFolders, temporaryFolder, withMode } from "../layout/load.testing"
import { BARE_FORM, check, FORM, placeOf, writeFiles } from "./check.testing"

const AS_ROOT = process.getuid?.() === 0

afterEach(removeTemporaryFolders)

describe("the check of a project's folders", () => {
  test("names what is missing, what is no folder and what the layout does not know", async () => {
    const folders = ["Projects/Acme/scratch", "Projects/Acme/drafts", "Projects/Ledger/docs"]
    const { root, file } = await deskOf([{ name: "Projects" }], folders, { form: FORM })
    await symlink(join(root, "Projects", "Ledger", "docs"), join(root, "Projects", "Acme", "data"))
    await writeFiles(root, { "Projects/Acme/notes.txt": "", "Projects/Acme/README.md": "" })
    const result = await check(file)
    expect(result.places).toStrictEqual([
      {
        path: "Projects/Acme",
        missing: ["docs"],
        no_folder: ["data"],
        unknown: ["notes.txt", "scratch"],
        unknown_total: 2,
      },
    ])
    expect([result.projects_total, result.projects_checked, result.projects_in_order]).toEqual([2, 2, 1])
    expect(Object.keys(result.fixes)).toEqual(["missing", "no_folder", "unknown"])
    expect(result.fixes.unknown).toBe(
      "Show it to the person, who says whether it goes or is added to the layout. Move nothing by hand: the tool for the trash takes it where it can.",
    )
  })

  test("holds each area to its own form", async () => {
    const areas = [
      { name: "Projects", form: { kept: ["docs"], required: ["docs"] } },
      { name: "Home", form: { kept: ["plans"], required: ["plans"] } },
    ]
    const { file } = await deskOf(areas, ["Projects/Acme/docs", "Home/Garden/docs"])
    const result = await check(file)
    expect(result.places).toStrictEqual([
      { path: "Home/Garden", missing: ["plans"], unknown: ["docs"], unknown_total: 1 },
    ])
  })

  test("says nothing of a project in order, with a guide or without one", async () => {
    const { root, file } = await deskOf([{ name: "Projects" }], ["Projects/Acme/docs", "Projects/Ledger/docs"], {
      form: FORM,
    })
    await writeFiles(root, { "Projects/Acme/AGENTS.md": "Do the work.\n" })
    const result = await check(file)
    expect(result).toMatchObject({ places: [], projects_checked: 2, projects_in_order: 2, left_out: [] })
    expect(result).not.toHaveProperty("fixes")
  })

  test("takes what git keeps in a project for no unknown entry, a file or a folder", async () => {
    const folders = ["Projects/Acme/.git", "Projects/Acme/.gitignore", "Projects/Acme/.github", "Projects/Ledger"]
    const { root, file } = await deskOf([{ name: "Projects" }], folders, { form: BARE_FORM })
    await writeFiles(root, {
      "Projects/Acme/.gitattributes": "",
      "Projects/Acme/.gitmodules": "",
      "Projects/Ledger/.git": "",
      "Projects/Ledger/.gitignore": "",
    })
    expect((await check(file)).places).toStrictEqual([
      { path: "Projects/Acme", unknown: [".github"], unknown_total: 1 },
    ])
  })

  test("asks for a guide only where the form requires one, and not of a free project", async () => {
    const projects = [{ name: "Archive", form: "free" }]
    const form = { kept: [], required: ["AGENTS.md"] }
    const { file } = await deskOf([{ name: "Home", form, projects }], ["Home/Archive/anything", "Home/Garden"])
    const result = await check(file)
    expect(result.places).toStrictEqual([{ path: "Home/Garden", missing: ["AGENTS.md"] }])
    const counts = { projects_total: 2, projects_checked: 1, projects_in_order: 1 }
    expect(result).toMatchObject({ free: ["Home/Archive"], ...counts })
  })

  test("leaves a project alone that no form is given for", async () => {
    const { file } = await deskOf([{ name: "Projects" }], ["Projects/Acme/docs", "Projects/Acme/src"])
    const counts = { projects_total: 1, projects_checked: 0, projects_in_order: 1 }
    expect(await check(file)).toMatchObject({ places: [], free: ["Projects/Acme"], ...counts })
  })

  test("passes over the system's files, and not over a folder under such a name", async () => {
    const { root, file } = await deskOf([{ name: "Home" }], ["Home/Garden/desktop.ini"], { form: BARE_FORM })
    await writeFiles(root, { "Home/Garden/.DS_Store": "", "Home/Garden/Thumbs.db": "" })
    expect((await check(file)).places).toStrictEqual([
      { path: "Home/Garden", unknown: ["desktop.ini"], unknown_total: 1 },
    ])
  })

  test("takes an entry for a folder of the form as the volume does", async () => {
    const folds = await foldsCase(await temporaryFolder())
    const { file } = await deskOf([{ name: "Projects" }], ["Projects/Acme/Docs"], { form: FORM })
    const found = placeOf(await check(file), "Projects/Acme")
    if (folds) expect(found).toBeUndefined()
    else expect(found).toMatchObject({ missing: ["docs"], unknown: ["Docs"] })
  })

  test("names the first entries of many, and counts them all", async () => {
    const names = Array.from({ length: 60 }, (_, at) => `Home/Garden/entry-${String(at).padStart(2, "0")}`)
    const { file } = await deskOf([{ name: "Home" }], names, { form: BARE_FORM })
    const found = placeOf(await check(file), "Home/Garden")
    expect([found.unknown.length, found.unknown[0], found.unknown_total]).toEqual([50, "entry-00", 60])
  })

  test.skipIf(AS_ROOT)("says that a project or an area cannot be listed", async () => {
    const areas = [{ name: "Projects" }, { name: "Home" }]
    const { root, file } = await deskOf(areas, ["Projects/Acme", "Home/Garden"], { form: BARE_FORM })
    await withMode(join(root, "Projects", "Acme"), 0o000, async () => {
      const result = await check(file)
      expect(placeOf(result, "Projects/Acme")).toMatchObject({ unreadable: true })
      expect(result.fixes.unreadable).toStartWith("Tell the person. The folder")
      expect([result.projects_checked, result.projects_in_order]).toEqual([1, 1])
    })
    await withMode(join(root, "Home"), 0o000, async () => {
      expect(await check(file)).toMatchObject({ unread: ["Home"], projects_checked: 1 })
    })
  })

  test("looks at one project alone, without what holds for the whole desk", async () => {
    const areas = [{ name: "Home", audience: "restricted" }, { name: "Projects" }]
    const { file } = await deskOf(areas, ["Home/Garden", "Projects/Acme", "Projects/Ledger"], { form: FORM })
    const result = await check(file, { project: "acme" })
    expect(result).toMatchObject({ places: [{ path: "Projects/Acme", missing: ["docs"] }], projects_total: 1 })
    expect(result).not.toHaveProperty("left_out")
    expect((await check(file)).left_out).toEqual(["Home"])
    expect((await check(file, {}, { clearance: "restricted" })).left_out).toEqual([])
  })
})
