import { afterEach, describe, expect, test } from "bun:test"
import { symlink, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"
import { resolveRoot, rootFolderProblems, rootPath } from "./folders"
import {
  deskOf,
  foldsCase,
  idOf,
  layoutFile,
  makeFolders,
  placesOf,
  problemsOf,
  readyLayout,
  removeTemporaryFolders,
  smallest,
  temporaryFolder,
} from "./load.testing"

afterEach(removeTemporaryFolders)

const projects = (...names: string[]) => names.map((name) => ({ name }))

describe("rootPath", () => {
  test("expands ~ and ~/... and normalizes, whether or not anything is there", () => {
    expect(rootPath("~", "/nowhere/home")).toBe("/nowhere/home")
    expect(rootPath("~/", "/nowhere/home")).toBe("/nowhere/home")
    expect(rootPath("~/Desk/../Work/", "/nowhere/home")).toBe("/nowhere/home/Work")
    expect(rootPath("/nowhere//Desk/./x/..")).toBe("/nowhere/Desk")
    expect(rootPath("~/Desk")).toBe(join(homedir(), "Desk"))
  })

  test("gives nothing for a root that stands for no absolute path", () => {
    for (const root of ["", "Desk", "~Desk", "./Desk", "../Desk"]) expect(rootPath(root, "/nowhere")).toBeUndefined()
  })

  test("gives nothing for ~ where the home directory is no absolute path", () => {
    for (const home of ["", "relative"]) {
      for (const root of ["~", "~/Desk"]) expect(rootPath(root, home)).toBeUndefined()
    }
  })
})

describe("resolveRoot", () => {
  test("gives the folder that the root stands for", async () => {
    const home = await temporaryFolder()
    await makeFolders(home, "Desk")
    expect(await resolveRoot("~", home)).toBe(home)
    expect(await resolveRoot("~/Desk", home)).toBe(join(home, "Desk"))
  })

  test("gives nothing where no folder is", async () => {
    const home = await temporaryFolder()
    const file = await layoutFile("text")
    for (const root of ["Desk", "~/missing", file, "/a\0b"]) expect(await resolveRoot(root, home)).toBeUndefined()
  })
})

describe("loadLayout on what the file says of folders", () => {
  test("refuses an entry for a project that is gone", async () => {
    const { file } = await deskOf([{ name: "Projects", projects: projects("Acme") }], ["Projects"])
    expect(await placesOf(file)).toEqual(["project_folder areas[0].projects[0].name"])
  })

  test("refuses an entry in an area that is not there", async () => {
    const { file } = await deskOf([{ name: "Projects", projects: projects("Acme") }])
    expect(await placesOf(file)).toEqual(["project_folder areas[0].projects[0].name"])
  })

  test("refuses an entry that is a link or a file", async () => {
    const root = await temporaryFolder()
    await makeFolders(root, "Projects/Acme")
    await symlink(join(root, "Projects/Acme"), join(root, "Projects/Linked"))
    await writeFile(join(root, "Projects/Notes"), "")
    const file = await layoutFile(
      smallest(root, { areas: [{ name: "Projects", projects: projects("Linked", "Notes", "Acme") }] }),
    )
    expect(await placesOf(file)).toEqual([
      "project_folder areas[0].projects[0].name",
      "project_folder areas[0].projects[1].name",
    ])
  })

  test("does not look up an entry whose name starts with a dot", async () => {
    const { file } = await deskOf([{ name: ".Areas", projects: projects(".hidden", ".gone") }], [".Areas/.hidden"])
    expect(await placesOf(file)).toEqual(["bad_name areas[0].projects[0].name", "bad_name areas[0].projects[1].name"])
  })

  test("refuses two spellings of one name for what the volume makes of them", async () => {
    const { root, file } = await deskOf([{ name: "Projects", projects: projects("Acme", "ACME") }], ["Projects/Acme"])
    const kind = (await foldsCase(root)) ? "same_project" : "project_folder"
    expect(await placesOf(file)).toEqual([`${kind} areas[0].projects[1].name`])
  })

  test("refuses one entry written twice", async () => {
    const { file } = await deskOf([{ name: "Projects", projects: projects("Acme", "Acme") }], ["Projects/Acme"])
    expect(await placesOf(file)).toEqual(["same_project areas[0].projects[1].name"])
  })

  test("refuses two areas that are one folder", async () => {
    const { file } = await deskOf([{ name: "Projects" }, { name: "Projects" }], ["Projects"])
    expect(await placesOf(file)).toEqual(["same_name areas[1].name", "same_area areas[1].name"])
  })

  test("refuses one folder that entries of two areas stand for", async () => {
    const area = { name: "Projects", projects: projects("Acme") }
    const { file } = await deskOf([area, area], ["Projects/Acme"])
    const problems = await problemsOf(file)
    expect(problems.map(({ kind, where }) => `${kind} ${where}`)).toEqual([
      "same_name areas[1].name",
      "same_area areas[1].name",
      "same_project areas[1].projects[0].name",
    ])
    expect(problems[2]!.detail).toBe('"Acme" in "Projects" is the folder of another entry.')
  })

  // Only a mount makes one folder of two places, which takes rights: the ids are given as a mount would make them.
  test("refuses an inbox or a drafts folder that is the folder of an area, a named project or the other", async () => {
    const { root } = await deskOf([], ["drafts", "inbox"])
    const [drafts, inbox] = [await idOf(join(root, "drafts")), await idOf(join(root, "inbox"))]
    const at = async (
      areas: Parameters<typeof rootFolderProblems>[2],
      folders = { drafts: "drafts", inbox: "inbox" },
    ) => (await rootFolderProblems(root, folders, areas)).map(({ kind, where, detail }) => [kind, where, detail])
    const refused = (key: string) => [
      "same_area",
      `${key}.folder`,
      `"${key}" at the root is also another folder of the layout.`,
    ]
    const mark = { name: "Acme", audience: "private" as const, form: { kept: [], required: [], other: [], free: true } }
    expect(await at([{ id: drafts, marks: new Map() }])).toEqual([refused("drafts")])
    expect(await at([{ id: undefined, marks: new Map([[inbox, mark]]) }])).toEqual([refused("inbox")])
    expect(await at([], { drafts: "inbox", inbox: "inbox" })).toEqual([
      ["same_area", "inbox.folder", '"inbox" at the root is also another folder of the layout.'],
    ])
    expect(await at([])).toEqual([])
    expect(await at([{ id: undefined, marks: new Map() }], { drafts: "gone", inbox: "gone" })).toEqual([])
  })

  test("takes one name for a project in each of two areas", async () => {
    const { file } = await deskOf(
      [
        { name: "Projects", projects: projects("Acme") },
        { name: "Home", projects: projects("Acme") },
      ],
      ["Projects/Acme", "Home/Acme"],
    )
    expect((await readyLayout(file)).areas.map(({ marks }) => marks.size)).toEqual([1, 1])
  })
})
