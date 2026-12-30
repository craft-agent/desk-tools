import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { INIT_COMMAND, removeTemporaryFolders, withMode } from "../layout/load.testing"
import { layoutCommand } from "../layout/refusal"
import { ensure, formDesk, refused, ROOT } from "./ensure.testing"
import { cardDesk } from "./known.testing"
import { snapshot } from "./tree.testing"

afterEach(removeTemporaryFolders)

const ACME = { area: "Projects", name: "Acme" }

describe("the area", () => {
  test("is refused alike where it is closed and where there is none", async () => {
    const areas = [{ name: "Projects" }, { name: "Vault", audience: "restricted" }, { name: "Work" }]
    const { file } = await cardDesk(areas, ["Projects", "Vault", "Work"])
    for (const area of ["Wrok", "Vault"]) {
      expect(await refused(file, { area, name: "Acme" })).toEqual({
        code: "not_found",
        message: `There is no area "${area}" that is open to this caller. Open are: Projects, Work.`,
        details: { reason: "unknown_area", areas: ["Projects", "Work"] },
      })
    }
  })

  test("is refused where its folder is not there yet, before the name is judged", async () => {
    const { file } = await cardDesk([{ name: "Work" }])
    expect(await refused(file, { area: "Work", name: ".x" })).toMatchObject({
      code: "invalid_argument",
      message: `"Work" has no folder yet. A person makes it with \`${layoutCommand(INIT_COMMAND, file)}\`.`,
    })
  })
})

describe("the name", () => {
  const names = [
    "",
    ".",
    "..",
    ".hidden",
    ".git",
    "a/b",
    " Acme",
    "Acme ",
    "A\nB",
    "Thumbs.db",
    "Desktop.ini",
    "x".repeat(256),
  ]

  test.each(names)("is refused as none for a project: %j", async (name) => {
    const { root, file } = await formDesk()
    const before = await snapshot(root)
    const told = await refused(file, { area: "Projects", name })
    expect([told.code, told.details]).toEqual(["invalid_argument", undefined])
    expect(told.message).toStartWith(`"${name}" is no name for a project: give the name of one folder`)
    expect(await snapshot(root)).toEqual(before)
  })

  test("is not that of the guide, in any spelling", async () => {
    const { root, file } = await formDesk()
    const before = await snapshot(root)
    for (const name of ["AGENTS.md", "agents.md"]) {
      expect((await refused(file, { area: "Projects", name })).message).toBe(
        `"${name}" is no name for a project: it is that of the file with the instructions of an area.`,
      )
    }
    expect(await snapshot(root)).toEqual(before)
  })

  test("is judged before anything else of the call", async () => {
    const { file } = await formDesk()
    const told = await refused(file, { area: "Projects", name: ".x", no_folder: true, summary: "" })
    expect(told.message).toContain("is no name for a project")
  })

  test("is too long for a record where its file's name would be", async () => {
    const { file } = await formDesk()
    const name = "x".repeat(252)
    const told = await refused(file, { area: "Projects", name, names: ["AGS"] })
    expect(told.message).toBe(`The name of "Projects/${name}" is too long for a record, whose file is called after it.`)
    expect(await ensure(file, { area: "Projects", name })).toMatchObject({ created: true })
  })
})

describe("no_folder", () => {
  test("is refused where the project has a folder, also with a record that says otherwise", async () => {
    const { file } = await formDesk(["Projects/Acme"], { "Projects/Acme": {} })
    expect(await refused(file, { ...ACME, no_folder: true, summary: "Other." })).toEqual({
      code: "invalid_argument",
      message: '"Projects/Acme" has a folder on the desk, so leave no_folder out.',
      details: undefined,
    })
  })

  test("needs an entry where something in the area is closed", async () => {
    const projects = [{ name: "Vault", audience: "restricted" }]
    const { file } = await cardDesk([{ name: "Projects", projects }], ["Projects/Vault"])
    expect(await refused(file, { area: "Projects", name: "OldShop", no_folder: true, summary: "" })).toEqual({
      code: "invalid_argument",
      message:
        'In "Projects" a record without a folder is shown to this caller only where the layout has an entry for its project. A person adds { "name": "OldShop", "folder": "none" } there first.',
      details: { reason: "needs_entry" },
    })
  })
})

describe("the fields of the record", () => {
  test("are held against the schema of a record, and named as arguments", async () => {
    const { file } = await formDesk()
    const args = { ...ACME, names: ["AGS", " x"], summary: "", links: [{ url: "ftp://a.example/" }] }
    const told = await refused(file, args)
    expect([told.code, told.details]).toEqual([
      "invalid_argument",
      {
        problems: [
          { kind: "wrong_value", where: "names[1]", detail: "It has a space at either end." },
          { kind: "wrong_value", where: "summary", detail: "It is empty." },
          { kind: "wrong_value", where: "links[0].url", detail: "It is no http or https address." },
        ],
      },
    ])
    expect(told.message).toStartWith("A record cannot hold what the call gives. names[1]: It has a space")
  })
})

describe("the record", () => {
  test("needs a folder for records in the layout", async () => {
    const { file } = await cardDesk([{ name: "Projects" }], ["Projects"], {}, { records: undefined })
    for (const args of [
      { ...ACME, summary: "S." },
      { ...ACME, no_folder: true },
    ]) {
      expect(await refused(file, args)).toEqual({
        code: "invalid_argument",
        message: `The layout names no folder for records, so nothing can be recorded of a project. A person adds one, such as "records": { "folder": "<name>" }, and runs \`${layoutCommand(INIT_COMMAND, file)}\`.`,
        details: { reason: "no_records" },
      })
    }
    expect(await ensure(file, ACME)).toMatchObject({ made: ["Projects/Acme"], recorded: false })
  })

  const record = { names: ["AGS"], summary: "Tools.", organization: "Holdings", links: [{ url: "https://a.example/" }] }

  test.each([
    { names: [] },
    { names: ["AGS", "Shop"] },
    { summary: "Other." },
    { status: "ended" },
    { organization: "holdings" },
    { links: [{ url: "https://a.example/", title: "A" }] },
  ])("that is there is not changed by %j", async (field) => {
    const { root, file } = await formDesk(["Projects/Acme"], { "Projects/Acme": record })
    const before = await snapshot(root)
    expect(await refused(file, { ...ACME, ...field })).toEqual({
      code: "invalid_argument",
      message: '"Projects/Acme" has a record already. Change it with desk_project_edit.',
      details: { reason: "recorded" },
    })
    expect(await snapshot(root)).toEqual(before)
  })

  test("that is broken is left for a person", async () => {
    const { file } = await formDesk(["Projects/Acme"], { "Projects/Acme": "{" })
    const told = await refused(file, { ...ACME, summary: "S." })
    expect(told.message).toBe(
      'The record of "Projects/Acme" is broken. A person puts it right first: cards/Projects/Acme.json.',
    )
    expect(told.details).toMatchObject({ reason: "broken_record", problems: [{ kind: "not_json" }] })
    expect(await ensure(file, ACME)).toMatchObject({
      recorded: false,
      project: { record: "broken", record_file: "cards/Projects/Acme.json", problems: [{ kind: "not_json" }] },
    })
  })

  test("is not written where the folder of the records is a link or a file", async () => {
    const { root, file } = await cardDesk([{ name: "Projects" }], ["Projects/Acme", "elsewhere", "cards"])
    await symlink("../elsewhere", join(root, "cards/Projects"))
    for (const name of ["Acme", "Beta"]) {
      expect(await refused(file, { area: "Projects", name, summary: "S." })).toEqual({
        code: "forbidden",
        message:
          '"cards/Projects" is out of reach. A folder of the records is a folder of its own, no link and no file.',
        details: { reason: "out_of_reach" },
      })
    }
  })

  test.skipIf(ROOT)("is not guessed where the records cannot be read", async () => {
    const { root, file } = await cardDesk([{ name: "Projects" }], ["Projects/Acme", "cards/Projects"])
    await withMode(join(root, "cards/Projects"), 0o000, async () => {
      for (const args of [
        { area: "Projects", name: "Beta" },
        { ...ACME, summary: "S." },
      ]) {
        expect(await refused(file, args)).toMatchObject({ code: "forbidden", details: { reason: "unreadable" } })
      }
      expect(await ensure(file, ACME)).toMatchObject({ made: [] })
    })
  })

  test("is not written over what lies at its place and is nobody's record", async () => {
    const changes = { trash: { folder: "Acme.json" } }
    const { root, file } = await cardDesk([{ name: "Projects" }], ["Projects/Acme"], {}, changes)
    await mkdir(join(root, "cards/Projects"), { recursive: true })
    await writeFile(join(root, "cards/Projects/Acme.json"), "mine")
    const before = await snapshot(root)
    expect(await refused(file, { ...ACME, summary: "S." })).toEqual({
      code: "invalid_argument",
      message:
        '"cards/Projects/Acme.json" is taken by something that is no record of "Projects/Acme". A person moves it away first.',
      details: { reason: "taken" },
    })
    expect(await snapshot(root)).toEqual(before)
  })
})

describe.skipIf(ROOT)("what cannot be looked at", () => {
  test("refuses every name of an area that cannot be listed", async () => {
    const { root, file } = await cardDesk([{ name: "Projects" }], ["Projects/Acme"])
    await withMode(join(root, "Projects"), 0o100, async () => {
      for (const name of ["Acme", "Beta"]) {
        expect(await refused(file, { area: "Projects", name })).toMatchObject({
          code: "forbidden",
          message: 'There is no permission to look at "Projects".',
        })
      }
    })
  })

  test("is not taken for a folder that is missing", async () => {
    const { root, file } = await formDesk(["Projects/Acme"])
    await withMode(join(root, "Projects/Acme"), 0o000, async () => {
      expect(await refused(file, ACME)).toMatchObject({
        code: "forbidden",
        message: 'There is no permission to look at "Projects/Acme/docs".',
      })
    })
  })
})

describe("where two refusals apply", () => {
  const records = { "Projects/Acme": { summary: "Tools." }, "Projects/Quay": { names: ["AGS"] } }
  const desk = () => formDesk(["Projects/Acme", "Projects/Quay"], records)

  test.each([
    ["the fields before the record", { summary: "" }, undefined],
    ["the record before the names", { names: ["AGS"] }, "recorded"],
  ])("%s come first", async (_, fields, reason) => {
    const { file } = await desk()
    const told = await refused(file, { ...ACME, ...fields })
    expect((told.details as { reason?: string }).reason).toBe(reason!)
  })

  test.skipIf(ROOT)("a shared name comes before a folder that may not be written", async () => {
    const { root, file } = await desk()
    await withMode(join(root, "Projects"), 0o500, async () => {
      const told = await refused(file, { area: "Projects", name: "AGS" })
      expect(told.details).toMatchObject({ reason: "shared_name" })
    })
  })
})

describe.skipIf(ROOT)("a folder that may not be written", () => {
  test.each([
    ["the area", "Projects", { area: "Projects", name: "Beta" }],
    ["the project", "Projects/Acme", ACME],
    ["the records", "cards/Projects", { ...ACME, summary: "S." }],
    ["the records' trash", "cards/.trash", { ...ACME, summary: "S." }],
  ])("refuses a call that would change %s", async (_, folder, args) => {
    const { root, file } = await formDesk(["Projects/Acme", "cards/Projects", "cards/.trash"])
    await withMode(join(root, folder), 0o500, async () => {
      const before = await snapshot(root)
      const told = await refused(file, args)
      expect([told.code, told.details]).toEqual(["forbidden", { reason: "not_writable" }])
      expect(told.message).toStartWith(`What "Projects/${args.name}" needs cannot be made`)
      expect(await snapshot(root)).toEqual(before)
    })
  })
})
