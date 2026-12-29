import { afterEach, describe, expect, test } from "bun:test"
import { chmod, mkdir, rename, rm, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { leftOut, listProjects } from "./desk"
import { listed, openAs, refusal } from "./desk.testing"
import { deskOf, idOf, removeTemporaryFolders } from "./load.testing"

afterEach(removeTemporaryFolders)

const HOME = {
  name: "Home",
  form: { kept: ["plans"] },
  projects: [
    { name: "Garden", audience: "restricted" },
    { name: "Acme", audience: "public", form: "free" },
  ],
}
const FOLDERS = ["Home/Garden", "Home/Acme", "Home/Archive"]

describe("listProjects", () => {
  test("gives each project the mark of its folder, else what its area has", async () => {
    const { root, file } = await deskOf([HOME], FOLDERS)
    const desk = await openAs(file, { clearance: "restricted" })
    const [home] = await listProjects(desk)
    const form = { kept: ["plans"], required: [], other: [], free: false }
    const dir = join(root, "Home", "Acme")
    expect(home!.projects[0]).toEqual({
      name: "Acme",
      area: "Home",
      path: "Home/Acme",
      dir,
      id: await idOf(dir),
      audience: "public",
      form: { ...form, free: true },
    })
    expect(home!.projects.map(({ name, audience }) => [name, audience])).toEqual([
      ["Acme", "public"],
      ["Archive", "private"],
      ["Garden", "restricted"],
    ])
    expect(home!.projects[1]!.form).toEqual(form)
  })

  test("leaves out what the caller may not see and says where", async () => {
    const areas = [HOME, { name: "Work" }, { name: "Vault", audience: "restricted" }]
    const { file } = await deskOf(areas, [...FOLDERS, "Work/Ledger", "Vault/Key"], {
      inbox: { folder: "inbox", audience: "restricted" },
    })
    const desk = await openAs(file)
    const result = await listProjects(desk)
    expect(await listed(desk)).toEqual({ Home: ["Acme", "Archive"], Work: ["Ledger"], Vault: [] })
    expect(result.map((entry) => [entry.leftOut, entry.unreadable])).toEqual([
      [true, false],
      [false, false],
      [true, false],
    ])
    expect(leftOut(desk, result)).toEqual(["Home", "Vault", "inbox"])
    expect(leftOut(desk, result, ["drafts"])).toEqual(["Home", "Vault"])
    expect(leftOut(desk, [], ["drafts", "inbox"])).toEqual(["inbox"])

    const narrow = await openAs(file, { clearance: "public" })
    expect(await listed(narrow)).toEqual({ Home: ["Acme"], Work: [], Vault: [] })
    expect(leftOut(narrow, await listProjects(narrow))).toEqual(["Home", "Work", "Vault", "inbox", "drafts"])

    const all = await openAs(file, { clearance: "restricted" })
    expect(leftOut(all, await listProjects(all))).toEqual([])
  })

  test("leaves a closed area out although one of its projects is open", async () => {
    const { file } = await deskOf([{ name: "Vault", audience: "restricted" }], ["Vault/Key", "Vault/Map"])
    const desk = await openAs(file, { open_places: ["Vault/Key"] })
    expect(await listed(desk)).toEqual({ Vault: ["Key"] })
    expect(leftOut(desk, await listProjects(desk))).toEqual(["Vault"])
    const open = await openAs(file, { open_places: ["Vault"] })
    expect(await listed(open)).toEqual({ Vault: ["Key", "Map"] })
    expect(leftOut(open, await listProjects(open))).toEqual([])
  })

  test("takes only folders without a leading dot for projects", async () => {
    const { root, file } = await deskOf([{ name: "Home" }], ["Home/Garden", "Home/.cache"])
    await writeFile(join(root, "Home", "notes.md"), "")
    await symlink(join(root, "Home", "Garden"), join(root, "Home", "linked"))
    const desk = await openAs(file)
    expect(await listed(desk)).toEqual({ Home: ["Garden"] })
    expect(leftOut(desk, await listProjects(desk))).toEqual([])
  })

  test("sorts projects by code point, without regard to case", async () => {
    const names = ["\u{1F600}", "gamma", "\uFF21", "Alpha", "beta"]
    const { file } = await deskOf(
      [{ name: "Home" }],
      names.map((name) => `Home/${name}`),
    )
    expect(await listed(await openAs(file))).toEqual({ Home: ["Alpha", "beta", "gamma", "\uFF21", "\u{1F600}"] })
  })

  test("takes a folder made after the layout was written for one of its area", async () => {
    const { root, file } = await deskOf([{ name: "Home", audience: "shared" }], ["Home"])
    const desk = await openAs(file)
    await mkdir(join(root, "Home", "New"))
    const [home] = await listProjects(desk)
    expect(home!.projects.map(({ name, audience }) => [name, audience])).toEqual([["New", "shared"]])
  })

  test("has no projects for an area that is not there, or is gone since the layout was read", async () => {
    const areas = [{ name: "Later", audience: "restricted" }, { name: "Gone" }]
    const { root, file } = await deskOf(areas, ["Gone/Acme"])
    const desk = await openAs(file)
    await rm(join(root, "Gone"), { recursive: true })
    const result = await listProjects(desk)
    expect(result.map((entry) => [entry.projects.length, entry.leftOut, entry.unreadable])).toEqual([
      [0, true, false],
      [0, false, false],
    ])
  })

  for (const [mode, what] of [
    [0o000, "listed"],
    [0o400, "looked into"],
  ] as const) {
    test.skipIf(process.getuid?.() === 0)(`says that a seen area cannot be ${what}, not a closed one`, async () => {
      const areas = [{ name: "Home" }, { name: "Vault", audience: "restricted" }]
      const { root, file } = await deskOf(areas, ["Home/Garden", "Vault/Key"])
      const desk = await openAs(file)
      await chmod(join(root, "Home"), mode)
      await chmod(join(root, "Vault"), mode)
      try {
        const result = await listProjects(desk)
        expect(result.map((entry) => [entry.projects, entry.leftOut, entry.unreadable])).toEqual([
          [[], false, true],
          [[], true, false],
        ])
      } finally {
        await chmod(join(root, "Home"), 0o700)
        await chmod(join(root, "Vault"), 0o700)
      }
    })
  }

  test("throws an AbortError for a cancelled call", async () => {
    const { file } = await deskOf([{ name: "Home" }], ["Home/Garden"])
    const desk = await openAs(file)
    await expect(listProjects(desk, AbortSignal.abort("stop"))).rejects.toMatchObject({ name: "AbortError" })
  })
})

describe("openDesk", () => {
  test("refuses every call once a marked project was renamed by hand", async () => {
    const { root, file } = await deskOf([HOME], FOLDERS)
    await rename(join(root, "Home", "Garden"), join(root, "Home", "Plot"))
    expect(await refusal(openAs(file, { clearance: "restricted" }))).toMatchObject({
      code: "layout_error",
      details: { reason: "invalid", problems: [{ kind: "project_folder", area: "Home" }] },
    })
  })
})
