import { afterEach, describe, expect, test } from "bun:test"
import { symlink } from "node:fs/promises"
import { join } from "node:path"
import { check, placeOf } from "../check/check.testing"
import { reasonsKept } from "../filing/promote.testing"
import { invoke } from "../tool"
import { add, put, reasonsOf } from "../writes/writes.testing"
import {
  deskOf,
  INIT_COMMAND,
  placesOf,
  problemsOf,
  readyLayout,
  removeTemporaryFolders,
  temporaryFolder,
} from "./load.testing"
import { layoutReadTool } from "./read"

afterEach(removeTemporaryFolders)

const AREAS = [{ name: "Projects", form: { kept: ["docs"] } }]

/** A desk with a project `Acme` whose layout names a folder for links, over what a test changes. */
async function linked(changes: Record<string, unknown> = {}, folders: string[] = []) {
  const changed = { clones: [await temporaryFolder()], clone_links: { folder: "repos" }, ...changes }
  return deskOf(AREAS, ["Projects/Acme/docs", ...folders], changed)
}

describe("clone_links", () => {
  test("is read, and is absent where the layout names none", async () => {
    expect((await readyLayout((await linked()).file)).folders.cloneLinks).toBe("repos")
    expect((await readyLayout((await deskOf([])).file)).folders).not.toHaveProperty("cloneLinks")
  })

  test.each(["drafts", ".TRASH", "agents.md"])("cannot be called %s, which every project holds", async (folder) => {
    const { file } = await linked({ clone_links: { folder } })
    expect(await placesOf(file)).toEqual(["same_name clone_links.folder"])
  })

  test("is told the place of the name that it takes", async () => {
    const { file } = await linked({ clone_links: { folder: "Drafts" } })
    expect((await problemsOf(file))[0]!.detail).toBe('"Drafts" is also the name at drafts.folder.')
  })

  test.each([
    ["a kept folder", { form: { kept: ["repos"] } }, "form"],
    ["another name of a form", { areas: [{ name: "Projects", form: { other: ["Repos"] } }] }, "areas[0].form"],
  ])("cannot be the name of %s", async (_, changes, where) => {
    const { file } = await linked(changes)
    expect(await placesOf(file)).toEqual([`bad_form ${where}`])
  })

  test.each([
    ["an area", { areas: [{ name: "repos" }] }],
    ["the inbox", { inbox: { folder: "repos" } }],
    ["the records", { records: { folder: "repos" } }],
  ])("may be called like %s at the root", async (_, changes) => {
    const { file } = await linked(changes)
    expect((await readyLayout(file)).folders.cloneLinks).toBe("repos")
  })

  test("has to be a name, and takes no other key", async () => {
    const bad = await linked({ clone_links: { folder: "a/b" } })
    expect(await placesOf(bad.file)).toEqual(["bad_name clone_links.folder"])
    const marked = await linked({ clone_links: { folder: "repos", audience: "public" } })
    expect(await placesOf(marked.file)).toEqual(["unknown_key clone_links.audience"])
  })

  test.each([
    ["no clones", { clones: undefined }],
    ["an empty list of them", { clones: [] }],
  ])("is refused beside %s", async (_, changes) => {
    const { file } = await linked(changes)
    expect((await problemsOf(file)).map(({ kind, where, detail }) => [kind, where, detail])).toEqual([
      ["wrong_value", "clone_links", "There are links only to clones, and clones names no folder for these."],
    ])
  })
})

describe("a project's folder of links", () => {
  test("is neither missing nor unknown in a check, and no folder where it is something else", async () => {
    const { root, file } = await linked({}, ["Projects/Beta/repos", "Projects/Beta/docs"])
    expect(placeOf(await check(file), "Projects/Beta")).toBeUndefined()
    expect(placeOf(await check(file), "Projects/Acme")).toBeUndefined()
    await symlink(root, join(root, "Projects/Acme/repos"))
    expect(placeOf(await check(file), "Projects/Acme")).toMatchObject({ no_folder: ["repos"] })
  })

  test("is unknown where the layout names none, as before", async () => {
    const { file } = await deskOf(AREAS, ["Projects/Acme/docs", "Projects/Acme/repos"])
    expect(placeOf(await check(file), "Projects/Acme")).toMatchObject({ unknown: ["repos"] })
  })

  test("is refused by a discard, as is what lies in it", async () => {
    const { root, file } = await linked()
    await put(root, "Projects/Acme/repos/notes")
    const paths = ["Projects/Acme/repos", "Projects/Acme/repos/notes"]
    expect(await reasonsOf(file, paths)).toEqual(Object.fromEntries(paths.map((path) => [path, "out_of_reach"])))
  })

  test("is one that a discard takes where the layout names none", async () => {
    const { root, file } = await deskOf(AREAS, ["Projects/Acme/docs"])
    await put(root, "Projects/Acme/repos/notes")
    expect(await add(file, ["Projects/Acme/repos"])).toBeDefined()
  })

  test("takes no file that is filed", async () => {
    const { root, file } = await linked()
    await put(root, "Projects/Acme/drafts/job/note.md")
    const item = { from: "Projects/Acme/drafts/job/note.md", to: "Projects/Acme/repos/note.md" }
    expect(await reasonsKept(file, [item])).toEqual(["out_of_reach"])
  })
})

describe("the view of a desk with links", () => {
  const view = (file: string, args: Record<string, unknown> = {}) =>
    invoke(layoutReadTool(INIT_COMMAND), { method: "view", ...args }, { cwd: "/", options: { layout_file: file } })

  test("names their folder for the whole desk and not for one project", async () => {
    const { file } = await linked()
    expect((await view(file)).clone_links).toEqual({ folder: "repos" })
    expect(await view(file, { project: "Acme" })).not.toHaveProperty("clone_links")
  })

  test("says nothing of links where the layout names no folder for them", async () => {
    const { file } = await deskOf([])
    expect(await view(file)).not.toHaveProperty("clone_links")
  })
})
