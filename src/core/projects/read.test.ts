import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, symlink } from "node:fs/promises"
import { join } from "node:path"
import { refusal } from "../layout/desk.testing"
import { deskOf, removeTemporaryFolders } from "../layout/load.testing"
import { cardDesk, CARDS } from "./known.testing"
import { call, list, listedPaths, view } from "./read.testing"

afterEach(removeTemporaryFolders)

const AREAS = [{ name: "Projects" }]

const BARE = { path: "Projects/Acme", audience: "private", has_folder: true, record: "none" }

describe("desk_project_read and the folder of the records", () => {
  test("is absent where the layout names none, and no project has a record", async () => {
    const { root, file } = await deskOf(AREAS, ["Projects/Acme"])
    await mkdir(join(root, CARDS))
    expect(await list(file)).toStrictEqual({
      root,
      projects: [BARE],
      projects_total: 1,
      ended_total: 0,
      left_out: [],
    })
    expect((await view(file, "Acme")).project).toMatchObject({ record: "none" })
  })

  test("is named although it is not there yet", async () => {
    const { file } = await cardDesk(AREAS, ["Projects/Acme"])
    const result = await list(file)
    expect([result.records_folder, result.projects, result.unread]).toEqual([CARDS, [BARE], undefined])
  })

  test("is not followed where it is a link, and named as unread", async () => {
    const { root, file } = await cardDesk(AREAS, ["Projects/Acme", "elsewhere/Projects"])
    await symlink(join(root, "elsewhere"), join(root, CARDS))
    const result = await list(file)
    expect([result.records_folder, result.projects, result.unread]).toEqual([CARDS, [BARE], [CARDS]])
  })

  test("is asked for a layout", async () => {
    const { root } = await deskOf(AREAS)
    expect((await refusal(list(join(root, "nowhere.json")))).code).toBe("layout_error")
    expect((await refusal(view(join(root, "nowhere.json"), "Acme"))).code).toBe("layout_error")
  })
})

describe("desk_project_read and its arguments", () => {
  test.each([
    { method: "list", project: "Acme" },
    { method: "view", project: "Acme", status: "all" },
    { method: "view", project: "Acme", organization: "Beta" },
    { method: "view", project: "Acme", limit: 1 },
    { method: "view", project: "Acme", cursor: "x" },
    { method: "view" },
  ])("refuses %j", async (args) => {
    const { file } = await cardDesk(AREAS, ["Projects/Acme"])
    expect((await refusal(call(file, args))).code).toBe("invalid_argument")
  })

  test("takes a clearance", async () => {
    const { file } = await cardDesk([{ name: "Projects", audience: "shared" }], ["Projects/Acme"])
    expect(listedPaths(await list(file, {}, { clearance: "public" }))).toEqual([])
  })
})
