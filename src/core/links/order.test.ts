import { afterEach, describe, expect, spyOn, test } from "bun:test"
import { existsSync } from "node:fs"
import { mkdir, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { refusal } from "../layout/desk.testing"
import { removeTemporaryFolders, withMode } from "../layout/load.testing"
import { putCard } from "../projects/known.testing"
import * as search from "../repositories/clones"
import { cloneOf, contents, FOLDER, linksDesk, order } from "./links.testing"

afterEach(removeTemporaryFolders)

const BROKEN = { "Projects/Acme": ["github.com/acme"], "Projects/Broken": null }

describe("a run over the projects", () => {
  test("makes the folder and the links, and tells each", async () => {
    const { file, code, folderOf } = await linksDesk()
    const shop = await cloneOf(code, "shop", "acme/shop")
    const web = await cloneOf(code, "web", "acme/web")
    const result = await order(file)
    expect(result).toEqual({
      folder: FOLDER,
      in_order: 2,
      in_order_projects: 1,
      projects: [
        {
          project: "Projects/Acme",
          made: [
            { name: "shop", repository: "github.com/acme/shop", clone: shop },
            { name: "web", repository: "github.com/acme/web", clone: web },
          ],
          replaced: [],
          taken_away: [],
          taken: [],
          elsewhere: [],
          unnamed: [],
          failed: [],
        },
      ],
    })
    expect(await contents(folderOf())).toEqual({ shop: `-> ${shop}`, web: `-> ${web}` })
  })

  test("changes nothing with check, and tells what it would", async () => {
    const { file, code, folderOf } = await linksDesk()
    await cloneOf(code, "shop", "acme/shop")
    await mkdir(folderOf())
    await symlink(join(code, "gone"), join(folderOf(), "old"))
    await cloneOf(code, "web", "acme/web")
    await symlink(join(code, "shop"), join(folderOf(), "web"))
    const before = await contents(folderOf())
    const result = await order(file, { check: true })
    expect(result.projects[0]).toMatchObject({
      made: [{ name: "shop" }],
      replaced: [{ name: "web", led_to: join(code, "shop") }],
      taken_away: [{ name: "old", led_to: join(code, "gone") }],
    })
    expect([result.in_order, result.in_order_projects]).toEqual([0, 0])
    expect(await contents(folderOf())).toEqual(before)
  })

  test("makes no folder where there is no link to make, or with check", async () => {
    const { file, code, folderOf } = await linksDesk()
    expect((await order(file)).projects).toEqual([])
    await cloneOf(code, "shop", "acme/shop")
    await order(file, { check: true })
    expect(existsSync(folderOf())).toBe(false)
  })

  test("takes one project by any of its names, and refuses a name that nobody has", async () => {
    const { root, file, code, folderOf } = await linksDesk({
      "Projects/Acme": ["github.com/acme/shop"],
      "Projects/Beta": ["github.com/beta"],
    })
    await putCard(root, "Projects/Acme.json", { names: ["Big Deal"], repositories: ["github.com/acme/shop"] })
    await cloneOf(code, "shop", "acme/shop")
    await cloneOf(code, "tool", "beta/tool")
    const result = await order(file, { project: "big deal" })
    expect(result.projects.map(({ project }) => project)).toEqual(["Projects/Acme"])
    expect(existsSync(folderOf("Projects/Beta"))).toBe(false)
    expect(result).not.toHaveProperty("left_out")
    const spy = spyOn(search, "findClones")
    expect(await refusal(order(file, { project: "Nobody" }))).toMatchObject({ code: "not_found" })
    expect(spy).not.toHaveBeenCalled()
    spy.mockRestore()
  })

  test("names the broken records, whatever was asked for", async () => {
    const { root, file } = await linksDesk(BROKEN)
    await putCard(root, "Projects/Broken.json", "{")
    for (const args of [{}, { project: "Acme" }]) {
      expect((await order(file, args)).unread_records).toEqual(["cards/Projects/Broken.json"])
    }
  })
})

describe("what cannot be listed", () => {
  const RECORDS = { "Projects/Acme": ["github.com/acme"], "Home/Birch": ["github.com/acme"] }

  test.each<[string, string, string]>([
    ["an area", "Home", "Home"],
    ["a folder of records", "cards/Home", "cards/Home"],
  ])("is told as %s", async (_, path, told) => {
    const { root, file } = await linksDesk(RECORDS, { areas: [{ name: "Projects" }, { name: "Home" }] })
    await withMode(join(root, path), 0o100, async () => {
      expect((await order(file)).unread).toEqual([told])
    })
    expect(await order(file)).not.toHaveProperty("unread")
  })

  test("is not told of an area that is closed to the caller", async () => {
    const areas = [{ name: "Projects" }, { name: "Home", audience: "restricted" }]
    const { root, file } = await linksDesk(RECORDS, { areas })
    await withMode(join(root, "Home"), 0o100, async () => {
      expect(await order(file)).not.toHaveProperty("unread")
    })
  })
})

describe("a project that is left alone", () => {
  /** What a project with a stale link of its own is given, and what of it stays. */
  test.each<[string, object | string | null]>([
    ["has no record", null],
    ["has a broken record", "{"],
    ["names no repository", {}],
    ["names only what is left out", { repositories: ["!github.com/acme/shop"] }],
  ])("because it %s", async (_, record) => {
    const { root, file, code, folderOf } = await linksDesk({ "Projects/Acme": null })
    if (record !== null) await putCard(root, "Projects/Acme.json", record)
    await mkdir(folderOf())
    await symlink(join(code, "gone"), join(folderOf(), "old"))
    const result = await order(file)
    expect(result.projects).toEqual([])
    expect(await contents(folderOf())).toEqual({ old: `-> ${join(code, "gone")}` })
  })

  test("because it has no folder", async () => {
    const areas = [{ name: "Projects", projects: [{ name: "Gone", folder: "none" }] }]
    const { root, file, code } = await linksDesk({}, { areas })
    await putCard(root, "Projects/Gone.json", { repositories: ["github.com/acme"] })
    await cloneOf(code, "shop", "acme/shop")
    expect((await order(file, { project: "Gone" })).projects).toEqual([])
    expect(existsSync(join(root, "Projects/Gone"))).toBe(false)
  })
})

describe("a folder of the links that is no folder", () => {
  test.each<[string, (at: string, code: string) => Promise<unknown>]>([
    ["a file", (at) => writeFile(at, "mine")],
    ["a link to a folder", (at, code) => symlink(code, at)],
  ])("is told and left as %s", async (_, make) => {
    const { file, code, folderOf } = await linksDesk()
    await cloneOf(code, "shop", "acme/shop")
    await make(folderOf(), code)
    const before = await contents(code)
    const result = await order(file)
    expect(result.projects).toMatchObject([{ no_folder: true, made: [], failed: [] }])
    expect(await contents(code)).toEqual(before)
  })
})

describe("a layout that cannot keep links", () => {
  test.each<[string, Record<string, unknown>, string, string]>([
    [
      "names no folder for links",
      { clone_links: undefined },
      "no_clone_links",
      'The layout names no folder for links to clones. A person adds one, such as "clone_links": { "folder": "<name>" }.',
    ],
    [
      "names none for records",
      { records: undefined },
      "no_records",
      "The layout names no folder for records, so nothing says which repositories a project has.",
    ],
  ])("is refused before a clone is looked for when it %s", async (_, changes, reason, message) => {
    const { file } = await linksDesk({ "Projects/Acme": null }, { changes })
    const spy = spyOn(search, "findClones")
    const told = await refusal(order(file))
    expect(told).toMatchObject({ code: "invalid_argument", details: { reason } })
    expect(told.message).toStartWith(message)
    expect(spy).not.toHaveBeenCalled()
    spy.mockRestore()
  })
})
