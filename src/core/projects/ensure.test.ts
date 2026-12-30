import { afterEach, describe, expect, test } from "bun:test"
import { draftEnsureTool } from "../drafts/ensure"
import { AUDIENCE_SEEN_BY } from "../layout/audience"
import { openAs } from "../layout/desk.testing"
import { INIT_COMMAND, removeTemporaryFolders } from "../layout/load.testing"
import { invoke } from "../tool"
import { namesIn } from "../writes/writes.testing"
import { cardText, context, ensure, formDesk } from "./ensure.testing"
import { findProject } from "./find"
import { cardDesk } from "./known.testing"
import { projectReadTool } from "./read"
import { modeOf } from "./tree.testing"

afterEach(removeTemporaryFolders)

const seen = { audience: "private", seen_by: AUDIENCE_SEEN_BY.private }

const made = (path: string) => ({ path, ...seen, has_folder: true, record: "none" })

/** Each field of a record with the key that the file has for it. */
const FIELDS: [string, unknown][] = [
  ["names", ["Acme Garden Shop", "AGS"]],
  ["summary", "A shop of garden tools."],
  ["status", "ended"],
  ["organization", "Acme Holdings"],
  ["links", [{ url: "https://shop.acme.example/", title: "The shop" }, { url: "https://status.acme.example/" }]],
]

describe("a new project", () => {
  test("gets its folder and the folders that the form requires, and no guide", async () => {
    const { root, file } = await formDesk()
    const result = await ensure(file, { area: "Projects", name: "Acme" })
    expect(result).toEqual({
      root,
      project: made("Projects/Acme"),
      created: true,
      made: ["Projects/Acme", "Projects/Acme/docs", "Projects/Acme/data"],
      recorded: false,
      guide_missing: true,
    })
    expect(await namesIn(root, "Projects/Acme")).toEqual(["data", "docs"])
    expect(await namesIn(root, "cards")).toEqual([])
  })

  test("gets its folder alone where the form requires nothing, under the area's spelling of the desk", async () => {
    const { root, file } = await cardDesk([{ name: "Projects" }], ["Projects"])
    const result = await ensure(file, { area: "projects", name: "Acme" })
    expect([result.project.path, result.made]).toEqual(["Projects/Acme", ["Projects/Acme"]])
    expect(result.guide_missing).toBeUndefined()
    expect(await namesIn(root, "Projects/Acme")).toEqual([])
  })

  test("is held against no requirement of a free form", async () => {
    const projects = [{ name: "Acme", folder: "none", form: "free" }]
    const { root, file } = await cardDesk(
      [{ name: "Projects", form: { kept: ["docs"], required: ["docs"] }, projects }],
      ["Projects"],
    )
    const result = await ensure(file, { area: "Projects", name: "Acme" })
    expect(result.made).toEqual(["Projects/Acme"])
    expect(await namesIn(root, "Projects/Acme")).toEqual([])
  })

  test.each(FIELDS)("gets a record with %s as it is given", async (key, value) => {
    const { root, file } = await formDesk()
    const result = await ensure(file, { area: "Projects", name: "Acme", [key]: value })
    expect(result).toMatchObject({ recorded: true, project: { record_file: "cards/Projects/Acme.json", [key]: value } })
    expect(await cardText(root, "Projects/Acme")).toBe(`${JSON.stringify({ version: 1, [key]: value }, null, 2)}\n`)
  })

  test("gets every field in the order of the format, and status only where it is ended", async () => {
    const { root, file } = await formDesk()
    const fields = Object.fromEntries([...FIELDS].reverse())
    await ensure(file, { area: "Projects", name: "Acme", ...fields })
    expect(Object.keys(JSON.parse(await cardText(root, "Projects/Acme")))).toEqual([
      "version",
      ...FIELDS.map(([key]) => key),
    ])
    await ensure(file, { area: "Projects", name: "Beta", status: "active" })
    expect(await cardText(root, "Projects/Beta")).toBe('{\n  "version": 1\n}\n')
  })

  test("is made with its record in one call, the records' folders for their owner alone", async () => {
    const { root, file } = await formDesk()
    const result = await ensure(file, { area: "Projects", name: "Acme", names: ["AGS"] })
    expect(result.made).toEqual([
      "Projects/Acme",
      "Projects/Acme/docs",
      "Projects/Acme/data",
      "cards",
      "cards/Projects",
    ])
    expect([await modeOf(root, "cards"), await modeOf(root, "cards/Projects")]).toEqual([0o700, 0o700])
    expect(await modeOf(root, "cards/Projects/Acme.json")).toBe(0o600)
    expect(await namesIn(root, "cards/Projects")).toEqual(["Acme.json"])
  })

  test("is found right after by its folder's name and by a recorded one", async () => {
    const { file } = await formDesk()
    await ensure(file, { area: "Projects", name: "Acme", names: ["AGS"] })
    const desk = await openAs(file)
    for (const name of ["Acme", "Projects/Acme", "ags"]) {
      expect((await findProject(desk, name)).path).toBe("Projects/Acme")
    }
    const job = { name: "job", project: "AGS" }
    expect(await invoke(draftEnsureTool(INIT_COMMAND), job, context(file))).toMatchObject({ project: "Projects/Acme" })
    const viewed = await invoke(projectReadTool(INIT_COMMAND), { method: "view", project: "AGS" }, context(file))
    expect(viewed).toMatchObject({ project: { path: "Projects/Acme", has_folder: true, record: "there" } })
  })

  test("is closed to others where its area is restricted", async () => {
    const areas = [{ name: "Home", audience: "restricted", form: { kept: ["docs"], required: ["docs"] } }]
    const { root, file } = await cardDesk(areas, ["Home"])
    const result = await ensure(file, { area: "Home", name: "Acme", names: ["AGS"] }, { clearance: "restricted" })
    expect(result.project.audience).toBe("restricted")
    for (const path of ["Home/Acme", "Home/Acme/docs", "cards", "cards/Home"]) {
      expect(await modeOf(root, path)).toBe(0o700)
    }
    expect(await modeOf(root, "cards/Home/Acme.json")).toBe(0o600)
  })

  test("takes the folder of the records that is there, in the spelling it has", async () => {
    const { root, file } = await cardDesk([{ name: "Projects" }], ["Projects", "cards/projects"])
    const result = await ensure(file, { area: "Projects", name: "Acme", names: ["AGS"] })
    expect(result.project.record_file).toBe("cards/projects/Acme.json")
    expect(await namesIn(root, "cards")).toEqual([".trash", "projects"])
  })
})
