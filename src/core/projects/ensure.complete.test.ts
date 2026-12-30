import { afterEach, describe, expect, test } from "bun:test"
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders } from "../layout/load.testing"
import { namesIn } from "../writes/writes.testing"
import { describeCall, ensure, formDesk } from "./ensure.testing"
import { cardDesk } from "./known.testing"
import { modeOf, snapshot } from "./tree.testing"

afterEach(removeTemporaryFolders)

const ACME = { area: "Projects", name: "Acme" }

async function lacking() {
  const desk = await formDesk(["Projects/Acme/docs"])
  await writeFile(join(desk.root, "Projects/Acme/docs/plan.md"), "plan")
  await writeFile(join(desk.root, "Projects/Acme/AGENTS.md"), "guide")
  await chmod(join(desk.root, "Projects/Acme/docs"), 0o750)
  return desk
}

describe("a project that is there", () => {
  test("gets what it lacks and nothing else, and a second call changes nothing", async () => {
    const { root, file } = await lacking()
    const before = await snapshot(root)
    const result = await ensure(file, ACME)
    expect([result.created, result.made, result.recorded]).toEqual([false, ["Projects/Acme/data"], false])
    expect(result.guide_missing).toBeUndefined()
    const { "Projects/Acme/data": added, ...rest } = await snapshot(root)
    expect(added).toBeDefined()
    expect(rest).toEqual(before)

    const complete = await snapshot(root)
    expect((await describeCall(file, ACME)).headline).toEqual({
      text: "Nothing is missing in the project {project}",
      values: { project: "Projects/Acme" },
    })
    expect(await ensure(file, ACME)).toMatchObject({ created: false, made: [], recorded: false })
    expect(await snapshot(root)).toEqual(complete)
  })

  test("is completed under the name its folder has, however the call spells it", async () => {
    const { file } = await lacking()
    const result = await ensure(file, { area: "Projects", name: "ACME" })
    expect([result.project.path, result.made]).toEqual(["Projects/Acme", ["Projects/Acme/data"]])
  })

  test("gets a record, and its folders stay as they are", async () => {
    const { root, file } = await formDesk(["Projects/Acme/docs", "Projects/Acme/data"])
    const result = await ensure(file, { ...ACME, names: ["AGS"] })
    expect(result.made).toEqual(["cards", "cards/Projects"])
    expect(result).toMatchObject({
      created: false,
      recorded: true,
      project: { record_file: "cards/Projects/Acme.json" },
    })
    expect(await namesIn(root, "cards/Projects")).toEqual(["Acme.json"])
  })

  test("is left as it is where its record says all that the call gives", async () => {
    const links = [{ url: "https://a.example/", title: "A" }, { url: "https://b.example/" }]
    const record = { names: ["Garden Shop", "AGS"], summary: "Tools.", organization: "Holdings", links }
    const { root, file } = await formDesk(["Projects/Acme/docs", "Projects/Acme/data"], { "Projects/Acme": record })
    const before = await snapshot(root)
    const given = {
      names: ["ags", "garden  shop"],
      summary: "Tools.",
      status: "active",
      organization: "Holdings",
      links: [...links].reverse(),
    }
    const result = await ensure(file, { ...ACME, ...given })
    expect(result).toMatchObject({ made: [], recorded: false, project: { record_file: "cards/Projects/Acme.json" } })
    expect(await snapshot(root)).toEqual(before)
  })

  test("takes the mode of a restricted project for what is made in it, and changes no other", async () => {
    const areas = [{ name: "Projects", form: { kept: ["docs"], required: ["docs"] } }]
    const restricted = [{ ...areas[0]!, projects: [{ name: "Vault", audience: "restricted" }] }]
    const { root, file } = await cardDesk(restricted, ["Projects/Vault"])
    await chmod(join(root, "Projects/Vault"), 0o750)
    const result = await ensure(file, { area: "Projects", name: "Vault" }, { clearance: "restricted" })
    expect(result.made).toEqual(["Projects/Vault/docs"])
    expect([await modeOf(root, "Projects/Vault"), await modeOf(root, "Projects/Vault/docs")]).toEqual([0o750, 0o700])
  })

  test("is told that the guide is missing where the form asks for one", async () => {
    const { file } = await formDesk(["Projects/Acme/docs", "Projects/Acme/data"])
    expect(await ensure(file, ACME)).toMatchObject({ made: [], guide_missing: true })
  })

  test("gets a required folder once, in the spelling in which it is kept, and no guide", async () => {
    const form = { kept: ["Docs"], required: ["docs", "DOCS", "agents.md"] }
    const { root, file } = await cardDesk([{ name: "Projects", form }], ["Projects/Acme"])
    expect((await ensure(file, ACME)).made).toEqual(["Projects/Acme/Docs"])
    expect(await namesIn(root, "Projects/Acme")).toEqual(["Docs"])
  })

  test("keeps a file that stands where a folder is required", async () => {
    const { root, file } = await formDesk(["Projects/Acme/data"])
    await writeFile(join(root, "Projects/Acme/docs"), "not a folder")
    expect((await ensure(file, ACME)).made).toEqual([])
    expect(await readFile(join(root, "Projects/Acme/docs"), "utf8")).toBe("not a folder")
  })
})

describe("a project without a folder", () => {
  test("gets its record alone, also with nothing in it", async () => {
    const { root, file } = await formDesk()
    const result = await ensure(file, { area: "Projects", name: "OldShop", no_folder: true })
    expect(result).toMatchObject({
      project: {
        path: "Projects/OldShop",
        has_folder: false,
        record: "there",
        record_file: "cards/Projects/OldShop.json",
      },
      created: false,
      made: ["cards", "cards/Projects"],
      recorded: true,
    })
    expect(result.guide_missing).toBeUndefined()
    expect(await namesIn(root, "Projects")).toEqual([])
    const again = await ensure(file, { area: "Projects", name: "oldshop", no_folder: true })
    expect(again).toMatchObject({ project: { path: "Projects/OldShop" }, made: [], recorded: false })
    expect(await namesIn(root, "cards/Projects")).toEqual(["OldShop.json"])
  })

  test("gets its folder back while its record is still there", async () => {
    const { root, file } = await formDesk([], { "Projects/Old Shop": { status: "ended" } })
    const result = await ensure(file, { area: "Projects", name: "old shop", status: "ended" })
    expect(result).toMatchObject({
      project: {
        path: "Projects/old shop",
        has_folder: true,
        status: "ended",
        record_file: "cards/Projects/Old Shop.json",
      },
      created: true,
      recorded: false,
    })
    expect(await namesIn(root, "cards/Projects")).toEqual(["Old Shop.json"])
  })

  test("is called as its entry spells it, and its folder takes the entry's mark", async () => {
    const projects = [{ name: "OldShop", folder: "none", audience: "restricted" }]
    const { root, file } = await cardDesk([{ name: "Projects", projects }], ["Projects"])
    const options = { clearance: "restricted" }
    const result = await ensure(file, { area: "Projects", name: "oldshop" }, options)
    expect([result.project.path, result.project.audience]).toEqual(["Projects/OldShop", "restricted"])
    expect(await namesIn(root, "Projects")).toEqual(["OldShop"])
    expect(await modeOf(root, "Projects/OldShop")).toBe(0o700)
  })

  test("is found by the names of its new record where the layout has an entry beside something closed", async () => {
    const projects = [
      { name: "Vault", audience: "restricted" },
      { name: "OldShop", folder: "none" },
    ]
    const { root, file } = await cardDesk([{ name: "Projects", projects }], ["Projects"])
    await mkdir(join(root, "Projects/Vault"))
    const result = await ensure(file, { area: "Projects", name: "OldShop", no_folder: true })
    expect(result).toMatchObject({ recorded: true, project: { record_file: "cards/Projects/OldShop.json" } })
  })
})
