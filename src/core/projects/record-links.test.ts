import { afterEach, describe, expect, spyOn, test } from "bun:test"
import { mkdir, symlink } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders } from "../layout/load.testing"
import { cloneOf, contents, linksDesk } from "../links/links.testing"
import * as search from "../repositories/clones"
import { describeCall as describeEdit, edit, recordText } from "./edit.testing"
import { describeCall as describeEnsure, ensure } from "./ensure.testing"

afterEach(removeTemporaryFolders)

const FACT = { label: "Links", value: { text: "put in order after it, also in the other projects that it concerns" } }

/** A desk whose project `Acme` has this record, and clones of `acme/shop` and `acme/web`. */
async function desk(repositories: string[] | null = [], others: Record<string, string[] | null> = {}) {
  const made = await linksDesk({ "Projects/Acme": repositories, ...others })
  const shop = await cloneOf(made.code, "shop", "acme/shop")
  const web = await cloneOf(made.code, "web", "acme/web")
  return { ...made, shop, web }
}

const link = (name: string, project = "Projects/Acme") => `${project}/repos/${name}`

const factsOf = async (described: Promise<{ facts: unknown[] }>) => (await described).facts

describe("a first record with repositories", () => {
  test("has the links of a project that is made, which the prompt says", async () => {
    const { file, shop, folderOf } = await desk(null)
    const args = { area: "Projects", name: "Beta", repositories: ["github.com/acme/shop"] }
    expect((await factsOf(describeEnsure(file, args))).at(-1)).toEqual(FACT)
    const result = await ensure(file, args)
    expect(result).toMatchObject({ recorded: true, created: true })
    expect(result.links).toEqual({
      made: [{ link: link("shop", "Projects/Beta"), repository: "github.com/acme/shop", clone: shop }],
      made_total: 1,
      in_order: 1,
    })
    expect(await contents(folderOf("Projects/Beta"))).toEqual({ shop: `-> ${shop}` })
  })
})

describe("a change of the repositories", () => {
  test("puts the links of one that is added in order", async () => {
    const { file, shop, folderOf } = await desk()
    const args = { project: "Acme", add_repositories: ["github.com/acme/shop"] }
    expect((await factsOf(describeEdit(file, args))).at(-1)).toEqual(FACT)
    expect((await edit(file, args)).links.made).toMatchObject([{ link: link("shop") }])
    expect(await contents(folderOf())).toEqual({ shop: `-> ${shop}` })
  })

  test("moves a link with a repository that goes over from another project, and back", async () => {
    const { file, shop, web, folderOf } = await desk(["github.com/acme"], { "Projects/Beta": [] })
    await edit(file, { project: "Acme", add_repositories: ["github.com/acme/web"] })
    const result = await edit(file, { project: "Beta", add_repositories: ["github.com/acme/shop"] })
    expect(result.links).toMatchObject({
      made: [{ link: link("shop", "Projects/Beta"), clone: shop }],
      removed: [{ link: link("shop"), led_to: shop }],
    })
    expect(await contents(folderOf())).toEqual({ web: `-> ${web}` })
    expect(await contents(folderOf("Projects/Beta"))).toEqual({ shop: `-> ${shop}` })
    const back = await edit(file, { project: "Beta", remove_repositories: ["github.com/acme/shop"] })
    expect(back.links).toMatchObject({
      made: [{ link: link("shop"), clone: shop }],
      removed: [{ link: link("shop", "Projects/Beta"), led_to: shop }],
    })
    expect(await contents(folderOf())).toEqual({ shop: `-> ${shop}`, web: `-> ${web}` })
    expect(await contents(folderOf("Projects/Beta"))).toEqual({})
  })

  test("takes the links away where the last one is taken out", async () => {
    const { file, shop, folderOf } = await desk(["github.com/acme/shop", "!github.com/acme/web"])
    await edit(file, { project: "Acme", add_repositories: ["github.com/acme/web-old"] })
    await edit(file, { project: "Acme", remove_repositories: ["github.com/acme/web-old"] })
    const result = await edit(file, { project: "Acme", remove_repositories: ["github.com/acme/shop"] })
    expect(result.links).toEqual({ removed: [{ link: link("shop"), led_to: shop }], removed_total: 1, in_order: 0 })
    expect(await contents(folderOf())).toEqual({})
  })

  test("leaves the links of a record that named none before and names none now", async () => {
    const { file, shop, folderOf } = await desk()
    await mkdir(folderOf())
    await symlink(shop, join(folderOf(), "by-hand"))
    const result = await edit(file, { project: "Acme", add_repositories: ["!github.com/acme/web"] })
    expect(result).not.toHaveProperty("links")
    expect(await contents(folderOf())).toEqual({ "by-hand": `-> ${shop}` })
  })

  test("says nothing of the links where none changed", async () => {
    const { file } = await desk()
    const result = await edit(file, { project: "Acme", add_repositories: ["github.com/acme/none"] })
    expect(result).not.toHaveProperty("links")
  })

  test("tells a name that is taken", async () => {
    const { file, folderOf } = await desk()
    await mkdir(join(folderOf(), "shop"), { recursive: true })
    const result = await edit(file, { project: "Acme", add_repositories: ["github.com/acme/shop"] })
    expect(result.links.taken).toEqual([{ link: link("shop"), repository: "github.com/acme/shop", by: "folder" }])
  })
})

describe("a call that changes no repository", () => {
  test.each<[string, (file: string) => Promise<[Record<string, unknown>, { facts: unknown[] }]>]>([
    [
      "a change of names",
      async (file) => {
        const args = { project: "Acme", add_names: ["Ledger"] }
        const described = await describeEdit(file, args)
        return [await edit(file, args), described]
      },
    ],
    [
      "a record without repositories",
      async (file) => {
        const args = { area: "Projects", name: "Beta", summary: "The workshop.", repositories: [] }
        const described = await describeEnsure(file, args)
        return [await ensure(file, args), described]
      },
    ],
    [
      "a project that lacks nothing",
      async (file) => {
        const args = { area: "Projects", name: "Acme" }
        const described = await describeEnsure(file, args)
        return [await ensure(file, args), described]
      },
    ],
  ])("looks for no clone: %s", async (_, run) => {
    const { file } = await desk(["github.com/acme"])
    const spy = spyOn(search, "findClones")
    try {
      const [result, described] = await run(file)
      expect(result).not.toHaveProperty("links")
      expect(described.facts).not.toContainEqual(FACT)
      expect(spy).not.toHaveBeenCalled()
    } finally {
      spy.mockRestore()
    }
  })
})

describe("a layout without a folder for links", () => {
  test("has the prompt and the result as they were, and looks for no clone", async () => {
    const { file, root } = await linksDesk({ "Projects/Acme": [] }, { changes: { clone_links: undefined } })
    const spy = spyOn(search, "findClones")
    try {
      const added = { project: "Acme", add_repositories: ["github.com/acme/shop"] }
      const made = { area: "Projects", name: "Beta", repositories: ["github.com/acme/web"] }
      const facts = [await factsOf(describeEdit(file, added)), await factsOf(describeEnsure(file, made))]
      expect(facts.flat()).not.toContainEqual(FACT)
      expect(Object.keys(await edit(file, added))).toEqual(["root", "project", "changed", "replaced", "restore_to"])
      expect(await ensure(file, made)).not.toHaveProperty("links")
      expect(await recordText(root)).toContain("github.com/acme/shop")
      expect(spy).not.toHaveBeenCalled()
    } finally {
      spy.mockRestore()
    }
  })
})
