import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, symlink } from "node:fs/promises"
import { join } from "node:path"
import { snapshot } from "../check/check.testing"
import { removeTemporaryFolders } from "../layout/load.testing"
import { cloneOf, contents, linksDesk, order } from "../links/links.testing"
import { edit } from "./edit.testing"
import { ensure } from "./ensure.testing"

afterEach(removeTemporaryFolders)

const link = (name: string, project = "Projects/Acme") => `${project}/repos/${name}`

/** A desk with these records, clones of `acme/shop` and `acme/web`, and one of nobody's repository. */
async function desk(records: Record<string, string[]>, areas?: unknown[]) {
  const made = await linksDesk(records, { areas })
  const shop = await cloneOf(made.code, "shop", "acme/shop")
  const web = await cloneOf(made.code, "web", "acme/web")
  const stray = await cloneOf(made.code, "stray", "nobody/stray")
  /** A link made by hand in a project's folder, which goes as soon as the project is visited. */
  const byHand = async (project: string) => {
    await mkdir(made.folderOf(project), { recursive: true })
    await symlink(stray, join(made.folderOf(project), "by-hand"))
  }
  return { ...made, shop, web, stray, byHand }
}

describe("a project that a change does not concern", () => {
  test.each<[string, (file: string) => Promise<Record<string, any>>, string]>([
    ["an edit", (file) => edit(file, { project: "Acme", add_repositories: ["github.com/acme/shop"] }), "Acme"],
    [
      "a first record",
      (file) => ensure(file, { area: "Projects", name: "Beta", repositories: ["github.com/acme"] }),
      "Beta",
    ],
  ])("is neither touched nor told by %s", async (_, call, name) => {
    const { file, code, folderOf, byHand } = await desk({ "Projects/Acme": [], "Projects/Other": ["github.com/other"] })
    await cloneOf(code, "tool", "other/tool")
    await mkdir(join(folderOf("Projects/Other"), "tool"), { recursive: true })
    await byHand("Projects/Other")
    const before = await snapshot(folderOf("Projects/Other"))
    const { links } = await call(file)
    expect(links.made.map((row: { link: string }) => row.link)).toContain(link("shop", `Projects/${name}`))
    expect(JSON.stringify(links)).not.toContain("Other")
    expect(await snapshot(folderOf("Projects/Other"))).toEqual(before)
  })
})

describe("a change of an entry", () => {
  test("concerns the projects whose entries lie below it, also those that they leave out", async () => {
    const { file, folderOf, shop, web, byHand } = await desk({
      "Projects/Acme": [],
      "Projects/Beta": ["github.com/acme/shop"],
      "Projects/Gamma": ["github.com/gamma", "!github.com/acme/web"],
    })
    await byHand("Projects/Beta")
    await byHand("Projects/Gamma")
    const { links } = await edit(file, { project: "Acme", add_repositories: ["github.com/acme"] })
    expect(links.removed.map((row: { link: string }) => row.link)).toEqual([
      link("by-hand", "Projects/Beta"),
      link("by-hand", "Projects/Gamma"),
    ])
    expect(await contents(folderOf())).toEqual({ web: `-> ${web}` })
    expect(await contents(folderOf("Projects/Beta"))).toEqual({ shop: `-> ${shop}` })
  })

  test("that leaves a repository out takes its link, and gives it back when it goes", async () => {
    const { file, folderOf, shop, web } = await desk({ "Projects/Acme": ["github.com/acme"] })
    await order(file)
    const left = await edit(file, { project: "Acme", add_repositories: ["!github.com/acme/web"] })
    expect(left.links.removed).toEqual([{ link: link("web"), led_to: web }])
    const back = await edit(file, { project: "Acme", remove_repositories: ["!github.com/acme/web"] })
    expect(back.links.made).toMatchObject([{ link: link("web"), clone: web }])
    expect(await contents(folderOf())).toEqual({ shop: `-> ${shop}`, web: `-> ${web}` })
  })
})

describe("a link that is there although another project has the repository", () => {
  const areas = (lamp: string) => [
    {
      name: "Projects",
      projects: [
        { name: "Acme", audience: "shared" },
        { name: "Lamp", audience: lamp },
      ],
    },
  ]
  const REPOSITORY = "github.com/acme/shop"
  const elsewhere = [{ link: link("shop"), repository: REPOSITORY, projects: ["Projects/Lamp"] }]

  test("is told by an edit, also where there is nothing else to tell", async () => {
    const { file } = await desk({ "Projects/Acme": ["github.com/acme"], "Projects/Lamp": [] }, areas("private"))
    await order(file)
    const given = await edit(file, { project: "Lamp", add_repositories: [REPOSITORY] })
    expect([given.links.elsewhere, given.links.elsewhere_total]).toEqual([elsewhere, 1])
    const again = await edit(file, { project: "Acme", add_repositories: ["github.com/acme/none"] })
    expect(again.links).toEqual({ elsewhere, elsewhere_total: 1, in_order: 2 })
  })

  test("is told only to a caller who may see the other project", async () => {
    const records = { "Projects/Acme": [], "Projects/Lamp": [REPOSITORY] }
    const args = { project: "Acme", add_repositories: ["github.com/acme"] }
    const closed = await edit((await desk(records, areas("restricted"))).file, args)
    expect(closed.links).not.toHaveProperty("elsewhere")
    expect(JSON.stringify(closed)).not.toContain("Lamp")
    const open = await edit((await desk(records, areas("restricted"))).file, args, { clearance: "restricted" })
    expect(open.links.elsewhere).toEqual(elsewhere)
  })
})

describe("a project above the clearance", () => {
  test("is told only where the change concerns it", async () => {
    const areas = [{ name: "Projects" }, { name: "Home", audience: "restricted" }]
    const records = { "Projects/Acme": [], "Home/Birch": ["github.com/other"] }
    const { file } = await desk(records, areas)
    const opened = { open_places: ["Home/Birch"] }
    const apart = await edit(file, { project: "Acme", add_repositories: ["github.com/acme/shop"] }, opened)
    expect(apart.links).not.toHaveProperty("above_clearance")
    const added = ["github.com/acme/web", "github.com/other/tool"]
    const meeting = await edit(file, { project: "Acme", add_repositories: added }, opened)
    expect(meeting.links.above_clearance).toEqual(["Home/Birch"])
  })
})
