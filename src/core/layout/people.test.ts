import { afterEach, describe, expect, test } from "bun:test"
import { lstat, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { check, writeFiles } from "../check/check.testing"
import { invoke } from "../tool"
import { deskFolderIds } from "./desk"
import { openAs } from "./desk.testing"
import { rootFolderProblems } from "./folders"
import { makeFolders, planFolders, proposeLayout } from "./init"
import {
  deskOf,
  idOf,
  INIT_COMMAND,
  placesOf,
  readyLayout,
  removeTemporaryFolders,
  temporaryFolder,
} from "./load.testing"
import { layoutReadTool } from "./read"

afterEach(removeTemporaryFolders)

const PEOPLE = { people: { folder: "rolodex" } }

describe("people.folder", () => {
  test("is read, and is absent where the layout names none", async () => {
    const named = await deskOf([], [], PEOPLE)
    expect((await readyLayout(named.file)).folders).toEqual({
      drafts: "drafts",
      inbox: "inbox",
      trash: ".trash",
      people: "rolodex",
    })
    const unnamed = await deskOf([])
    expect((await readyLayout(unnamed.file)).folders).not.toHaveProperty("people")
  })

  test.each([
    ["drafts", "drafts", "people.folder"],
    ["inbox", "Inbox", "people.folder"],
    ["trash", ".trash", "people.folder"],
    ["the records", "CARDS", "people.folder"],
    ["guide", "agents.md", "guide"],
    ["an area", "PROJECTS", "areas[0].name"],
  ])("has to differ from the name of %s", async (_, folder, where) => {
    const changes = { records: { folder: "cards" }, people: { folder } }
    const { file } = await deskOf([{ name: "Projects" }], [], changes)
    expect(await placesOf(file)).toEqual([`same_name ${where}`])
  })

  test("has to be a name, and takes no other key", async () => {
    const bad = await deskOf([], [], { people: { folder: "a/b" } })
    expect(await placesOf(bad.file)).toEqual(["bad_name people.folder"])
    const marked = await deskOf([], [], { people: { folder: "rolodex", audience: "public" } })
    expect(await placesOf(marked.file)).toEqual(["unknown_key people.audience"])
  })

  // Only a mount makes one folder of two places, which takes rights: the ids are given as a mount would make them.
  test("is refused where it is the folder of an area or of another place at the root", async () => {
    const { root } = await deskOf([], ["drafts", "inbox", "rolodex"])
    const id = await idOf(join(root, "rolodex"))
    const refused = [["same_area", "people.folder", '"rolodex" at the root is also another folder of the layout.']]
    type Folders = Parameters<typeof rootFolderProblems>[1]
    const at = async (folders: Partial<Folders>, areas: Parameters<typeof rootFolderProblems>[2] = []) => {
      const all = { drafts: "drafts", inbox: "inbox", people: "rolodex", ...folders }
      return (await rootFolderProblems(root, all, areas)).map(({ kind, where, detail }) => [kind, where, detail])
    }
    expect(await at({}, [{ id, marks: new Map() }])).toEqual(refused)
    expect(await at({ inbox: "rolodex" })).toEqual(refused)
    expect(await at({ records: "rolodex" })).toEqual(refused)
    expect(await at({})).toEqual([])
  })

  test("is one of the desk's folders, where no guide's link may lead", async () => {
    const { root, file } = await deskOf([], ["rolodex"], PEOPLE)
    expect(await deskFolderIds(await openAs(file))).toContain(await idOf(join(root, "rolodex")))
  })
})

describe("the folder of the people at init", () => {
  const layout = (root: string) => ({ ...proposeLayout({ root, areas: [], inbox: "private" }), ...PEOPLE })

  test("is made for the owner's account alone", async () => {
    const root = await temporaryFolder()
    const plan = await planFolders(layout(root))
    expect(plan.make).toContainEqual({ path: join(root, "rolodex"), restricted: true })
    await makeFolders(plan, () => {})
    expect((await lstat(join(root, "rolodex"))).mode & 0o777).toBe(0o700)
  })

  test("is named where a file lies in its way", async () => {
    const root = await temporaryFolder()
    await writeFile(join(root, "rolodex"), "")
    expect((await planFolders(layout(root))).blocked).toEqual([join(root, "rolodex")])
  })
})

/** What a desk tells of itself, without the folder it lies in, which differs from desk to desk. */
const told = (result: Record<string, unknown>, root: string) => JSON.stringify(result).replaceAll(root, "<desk>")

describe("desk_layout_read", () => {
  const areas = [{ name: "Projects" }]
  const form = { kept: ["docs"], required: ["docs"] }
  const view = (file: string) =>
    invoke(layoutReadTool(INIT_COMMAND), { method: "view" }, { cwd: "/", options: { layout_file: file } })

  async function answers(changes: Record<string, unknown>, folders: string[]) {
    const made = await deskOf(areas, ["Projects/Acme/docs", ...folders], { form, ...changes })
    const guide = "See `./rolodex`, `../../rolodex` and [all](./rolodex).\n"
    await writeFiles(made.root, { "Projects/Acme/AGENTS.md": guide, "AGENTS.md": "Ask `./rolodex`.\n" })
    return { view: told(await view(made.file), made.root), check: told(await check(made.file), made.root) }
  }

  test("says of a desk that names the folder what it says of one that does not", async () => {
    const without = await answers({}, [])
    expect(await answers(PEOPLE, [])).toEqual(without)
    expect(await answers(PEOPLE, ["rolodex"])).toEqual(without)
  })
})
