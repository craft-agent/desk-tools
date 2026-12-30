import { afterEach, describe, expect, test } from "bun:test"
import { join } from "node:path"
import { invoke } from "../tool"
import { deskFolderIds } from "./desk"
import { openAs } from "./desk.testing"
import { rootFolderProblems } from "./folders"
import { deskOf, idOf, INIT_COMMAND, placesOf, readyLayout, removeTemporaryFolders } from "./load.testing"
import { layoutReadTool } from "./read"

afterEach(removeTemporaryFolders)

const RECORDS = { records: { folder: "cards" } }

describe("records.folder", () => {
  test("is read, and is absent where the layout names none", async () => {
    const named = await deskOf([], [], RECORDS)
    expect((await readyLayout(named.file)).folders).toEqual({
      drafts: "drafts",
      inbox: "inbox",
      trash: ".trash",
      records: "cards",
    })
    const unnamed = await deskOf([])
    expect((await readyLayout(unnamed.file)).folders).not.toHaveProperty("records")
  })

  test.each([
    ["drafts", "drafts", "records.folder"],
    ["inbox", "Inbox", "records.folder"],
    ["trash", ".trash", "records.folder"],
    ["guide", "agents.md", "guide"],
    ["an area", "PROJECTS", "areas[0].name"],
  ])("has to differ from the name of %s", async (_, folder, where) => {
    const { file } = await deskOf([{ name: "Projects" }], [], { records: { folder } })
    expect(await placesOf(file)).toEqual([`same_name ${where}`])
  })

  test("has to be a name, and takes no other key", async () => {
    const bad = await deskOf([], [], { records: { folder: "a/b" } })
    expect(await placesOf(bad.file)).toEqual(["bad_name records.folder"])
    const marked = await deskOf([], [], { records: { folder: "cards", audience: "public" } })
    expect(await placesOf(marked.file)).toEqual(["unknown_key records.audience"])
  })

  // Only a mount makes one folder of two places, which takes rights: the ids are given as a mount would make them.
  test("is refused where it is the folder of an area, of the inbox or of the drafts", async () => {
    const { root } = await deskOf([], ["drafts", "inbox", "cards"])
    const cards = await idOf(join(root, "cards"))
    const refused = [["same_area", "records.folder", '"cards" at the root is also another folder of the layout.']]
    const at = async (
      areas: Parameters<typeof rootFolderProblems>[2],
      folders: Parameters<typeof rootFolderProblems>[1] = { drafts: "drafts", inbox: "inbox", records: "cards" },
    ) => (await rootFolderProblems(root, folders, areas)).map(({ kind, where, detail }) => [kind, where, detail])
    expect(await at([{ id: cards, marks: new Map() }])).toEqual(refused)
    expect(await at([], { drafts: "drafts", inbox: "cards", records: "cards" })).toEqual(refused)
    expect(await at([], { drafts: "cards", inbox: "inbox", records: "cards" })).toEqual(refused)
    expect(await at([])).toEqual([])
    expect(await at([{ id: cards, marks: new Map() }], { drafts: "drafts", inbox: "inbox" })).toEqual([])
  })
})

test("the folder of the records is one of the desk's, where no guide's link may lead", async () => {
  const { root, file } = await deskOf([], ["cards"], RECORDS)
  expect(await deskFolderIds(await openAs(file))).toContain(await idOf(join(root, "cards")))
})

describe("the view of a desk with records", () => {
  const view = (file: string, args: Record<string, unknown> = {}) =>
    invoke(layoutReadTool(INIT_COMMAND), { method: "view", ...args }, { cwd: "/", options: { layout_file: file } })

  test("names their folder for the whole desk and not for one project", async () => {
    const { file } = await deskOf([{ name: "Projects" }], ["Projects/Acme"], RECORDS)
    expect((await view(file)).records).toEqual({ folder: "cards" })
    expect(await view(file, { project: "Acme" })).not.toHaveProperty("records")
  })

  test("says nothing of records where the layout names no folder for them", async () => {
    const { file } = await deskOf([])
    expect(await view(file)).not.toHaveProperty("records")
  })
})
