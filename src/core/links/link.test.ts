import { afterEach, describe, expect, spyOn, test } from "bun:test"
import { existsSync } from "node:fs"
import { mkdir, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { INIT_COMMAND, removeTemporaryFolders, withMode } from "../layout/load.testing"
import { writeCalls } from "../projects/calls.testing"
import { putCard } from "../projects/known.testing"
import * as search from "../repositories/clones"
import { linksAnswer, MAX_SHOWN_LINKS } from "./answer"
import { projectLinkTool } from "./link"
import { cloneOf, contents, linksDesk } from "./links.testing"
import type { LinksOrder } from "./order"

afterEach(removeTemporaryFolders)

const tool = projectLinkTool(INIT_COMMAND)

const { call, describeCall, refused } = writeCalls(tool)

const target = async (file: string, args: Record<string, unknown>) =>
  tool.targets!(tool.input.strict().parse(args), { cwd: "/", options: { layout_file: file } })

/** `Acme` with a link to make, one to replace, one to take away, a name that is taken and no name for one. */
async function desk() {
  const made = await linksDesk()
  const { code, folderOf } = made
  const shop = await cloneOf(code, "shop", "acme/shop")
  const kit = await cloneOf(code, "kit", "acme/kit")
  await cloneOf(code, "notes", "acme/notes")
  await cloneOf(code, "agents", "acme/.agents")
  const folder = folderOf()
  await mkdir(folder)
  await symlink(shop, join(folder, "kit"))
  await symlink(join(code, "gone"), join(folder, "old"))
  await writeFile(join(folder, "notes"), "mine")
  return { ...made, folder, shop, kit, at: (name: string) => `Projects/Acme/repos/${name}` }
}

describe("desk_project_link", () => {
  test("is an idempotent change of the projects that can do without its description", () => {
    expect(tool).toMatchObject({ id: "desk_project_link", toolset: "projects", class: "idempotent" })
    expect(tool.needsDescription).toBeUndefined()
  })

  test("puts the links in order and gives each by its path from the root", async () => {
    const { root, file, code, shop, kit, at } = await desk()
    expect(await call(file, {})).toEqual({
      root,
      folder: "repos",
      made: [{ link: at("shop"), repository: "github.com/acme/shop", clone: shop }],
      made_total: 1,
      replaced: [{ link: at("kit"), repository: "github.com/acme/kit", clone: kit, led_to: shop }],
      replaced_total: 1,
      removed: [{ link: at("old"), led_to: join(code, "gone") }],
      removed_total: 1,
      taken: [{ link: at("notes"), repository: "github.com/acme/notes", by: "file" }],
      taken_total: 1,
      unnamed: [{ link: "Projects/Acme/repos", repository: "github.com/acme/.agents" }],
      unnamed_total: 1,
      in_order: 2,
    })
    const again = await call(file, {})
    expect(Object.keys(again).sort()).toEqual([
      "folder",
      "in_order",
      "root",
      "taken",
      "taken_total",
      "unnamed",
      "unnamed_total",
    ])
  })

  test("gives what it could not do or see", async () => {
    const areas = [{ name: "Projects" }, { name: "Home", audience: "restricted" }]
    const records = { "Projects/Acme": ["github.com/acme"], "Projects/Beta": ["github.com/acme"], "Home/Birch": null }
    const { root, file, folderOf } = await linksDesk(records, {
      areas,
      changes: { clones: ["/nowhere-for-clones"] },
    })
    await putCard(root, "Projects/Broken.json", "{")
    await mkdir(join(root, "Projects/Broken"))
    await writeFile(folderOf("Projects/Beta"), "mine")
    expect(await call(file, {})).toEqual({
      root,
      folder: "repos",
      in_order: 0,
      no_folder: ["Projects/Beta/repos"],
      clones_unread: ["/nowhere-for-clones"],
      unread_records: ["cards/Projects/Broken.json"],
      left_out: ["Home"],
    })
  })

  test("gives a failure by its link, and by the folder where that cannot be listed", async () => {
    const { file, code, folderOf } = await linksDesk()
    await cloneOf(code, "shop", "acme/shop")
    await mkdir(folderOf())
    await withMode(folderOf(), 0o500, async () => {
      expect((await call(file, {})).errors).toEqual({ "Projects/Acme/repos/shop": "EACCES" })
    })
    await withMode(folderOf(), 0o100, async () => {
      expect((await call(file, {})).errors).toEqual({ "Projects/Acme/repos": "EACCES" })
    })
  })

  test("gives where a link that has a name leads, and the links that are there although others have them", async () => {
    const areas = [{ name: "Projects", projects: [{ name: "Acme", audience: "shared" }] }]
    const records = { "Projects/Acme": ["github.com/acme"], "Projects/Lamp": ["github.com/acme/theme"] }
    const { file, code, folderOf } = await linksDesk(records, { areas })
    await cloneOf(code, "theme", "acme/theme")
    await cloneOf(code, "kit", "acme/kit")
    await mkdir(folderOf())
    await symlink(join(code, "no-clone"), join(folderOf(), "kit"))
    await mkdir(join(code, "no-clone"))
    const result = await call(file, { project: "Acme" })
    const link = (name: string) => `Projects/Acme/repos/${name}`
    const repository = "github.com/acme/kit"
    expect(result.taken).toEqual([{ link: link("kit"), repository, by: "link", leads_to: join(code, "no-clone") }])
    const theme = { link: link("theme"), repository: "github.com/acme/theme", projects: ["Projects/Lamp"] }
    expect([result.elsewhere, result.elsewhere_total]).toEqual([[theme], 1])
  })

  test("is about one project, by any of its names, where one is given", async () => {
    const records = { "Projects/Acme": ["github.com/acme"], "Projects/Beta": ["github.com/beta"] }
    const { root, file, code } = await linksDesk(records)
    await putCard(root, "Projects/Beta.json", { names: ["Big Deal"], repositories: ["github.com/beta"] })
    await cloneOf(code, "shop", "acme/shop")
    await cloneOf(code, "tool", "beta/tool")
    const result = await call(file, { project: "big deal" })
    expect(result.made.map(({ link }: { link: string }) => link)).toEqual(["Projects/Beta/repos/tool"])
    expect(result).not.toHaveProperty("left_out")
  })

  test("names the folder of the project's links as its target, there or not, and none without one", async () => {
    const { file, folderOf } = await linksDesk()
    expect(await target(file, { project: "acme" })).toEqual([folderOf()])
    expect(existsSync(folderOf())).toBe(false)
    expect(await target(file, {})).toEqual(["*"])
  })

  test.each<[string, Record<string, unknown>, Record<string, unknown>, string]>([
    ["no folder for links", { clone_links: undefined }, {}, "no_clone_links"],
    ["no folder for records", { records: undefined }, {}, "no_records"],
    ["no such project", {}, { project: "Nobody" }, "unknown_project"],
  ])("is refused before anyone is asked where there is %s", async (_, changes, args, reason) => {
    const { file } = await linksDesk({ "Projects/Acme": null }, { changes })
    const spy = spyOn(search, "findClones")
    expect((await refused(file, args)).details).toMatchObject({ reason })
    expect(spy).not.toHaveBeenCalled()
    spy.mockRestore()
  })
})

const CHANGES = {
  label: "Changes",
  value: { text: "makes what is missing, takes away what is out of date, and touches nothing else" },
}

describe("its prompt", () => {
  test("says what the call does, and names the project where one is given", async () => {
    const { file } = await desk()
    const headline = { text: "About to put the links to clones in order" }
    expect(await describeCall(file, {})).toEqual({ headline, facts: [CHANGES] })
    const project = { label: "Project", value: "Projects/Acme" }
    expect(await describeCall(file, { project: "acme" })).toEqual({ headline, facts: [project, CHANGES] })
  })

  test("is the same whatever clones there are, and takes no search", async () => {
    const { file, code, folder } = await desk()
    const spy = spyOn(search, "findClones")
    const before = await describeCall(file, { project: "Acme" })
    await cloneOf(code, "web", "acme/web")
    expect(await describeCall(file, { project: "Acme" })).toEqual(before)
    await target(file, { project: "Acme" })
    await tool.gate!(tool.input.strict().parse({}), { cwd: "/", options: { layout_file: file } })
    expect(spy).not.toHaveBeenCalled()
    spy.mockRestore()
    expect(Object.keys(await contents(folder))).toEqual(["kit", "notes", "old"])
  })
})

describe("a project that is closed to the caller", () => {
  const answered = async (withHidden: boolean) => {
    const records = {
      "Projects/Acme": ["github.com/acme"],
      ...(withHidden && { "Projects/Merger": ["github.com/acme/shop"] }),
    }
    const entries = withHidden ? [{ name: "Merger", audience: "restricted" }] : []
    const { root, file, code } = await linksDesk(records, { areas: [{ name: "Projects", projects: entries }] })
    await cloneOf(code, "shop", "acme/shop")
    const said = JSON.stringify([await describeCall(file, {}), await call(file, {})])
    return said.replaceAll(code, "<code>").replaceAll(root, "<root>")
  }

  test("is told by nothing but that its area has something closed", async () => {
    const [with_, without] = [await answered(true), await answered(false)]
    expect(with_).not.toContain("Merger")
    expect(with_).toBe(without.replace(/\}\]$/, ',"left_out":["Projects"]}]'))
  })
})

describe("the rows of a result", () => {
  test(`are at most ${MAX_SHOWN_LINKS} of each list, with how many there are`, () => {
    const made = Array.from({ length: MAX_SHOWN_LINKS + 1 }, (_, at) => ({
      name: `n${at}`,
      repository: `github.com/acme/n${at}`,
      clone: `/code/n${at}`,
    }))
    const rows = { made, replaced: [], taken_away: [], taken: [], elsewhere: [], unnamed: [], failed: [] }
    const order: LinksOrder = {
      folder: "repos",
      projects: [{ project: "Projects/Acme", ...rows }],
      in_order: 0,
      in_order_projects: 0,
    }
    const answer = linksAnswer(order)
    expect([answer.made!.length, answer.made_total]).toEqual([MAX_SHOWN_LINKS, MAX_SHOWN_LINKS + 1])
  })
})
