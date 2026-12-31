import { afterEach, describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { AUDIENCES } from "../layout/audience"
import { removeTemporaryFolders } from "../layout/load.testing"
import { cloneOf, contents, linksDesk, order } from "./links.testing"

afterEach(removeTemporaryFolders)

const HIDDEN = "Merger"

/** `Acme` names an owner, and a restricted project one of its repositories more exactly. */
async function desks(withHidden: boolean) {
  const records = {
    "Projects/Acme": ["github.com/acme"],
    ...(withHidden && { [`Projects/${HIDDEN}`]: ["github.com/acme/shop"] }),
  }
  const entries = withHidden ? [{ name: HIDDEN, audience: "restricted" }] : []
  const desk = await linksDesk(records, { areas: [{ name: "Projects", projects: entries }] })
  await cloneOf(desk.code, "shop", "acme/shop")
  return desk
}

describe("a project of a narrower audience", () => {
  test.each([...AUDIENCES])("takes no link from a project with a wider one, with clearance %s", async (clearance) => {
    const { file, folderOf, code } = await desks(true)
    const result = await order(file, {}, { options: { clearance } })
    if (clearance === "public" || clearance === "shared") {
      expect(result.projects).toEqual([])
      return
    }
    expect(await contents(folderOf())).toEqual({ shop: `-> ${code}/shop` })
    const acme = result.projects.find(({ project }) => project === "Projects/Acme")!
    expect(acme.made.map(({ name }) => name)).toEqual(["shop"])
    if (clearance === "private") expect(JSON.stringify(result)).not.toContain(HIDDEN)
  })

  test("is told by nothing to a caller who may not see it, also once the link is there", async () => {
    const told = []
    for (const withHidden of [true, false]) {
      const { file, root, code } = await desks(withHidden)
      const results = [await order(file, {}, { options: {} }), await order(file)]
      told.push(results.map((result) => JSON.stringify(result).replaceAll(code, "<code>").replaceAll(root, "<root>")))
    }
    expect(told[0]).toEqual(told[1]!.map((result) => result.replace(/}$/, ',"left_out":["Projects"]}')))
  })

  test("gets the link itself, leaves the wider one its own, and is named there to who may see it", async () => {
    const { file, folderOf, code } = await desks(true)
    const result = await order(file, {}, { options: { clearance: "restricted" } })
    for (const project of ["Projects/Acme", `Projects/${HIDDEN}`]) {
      expect(await contents(folderOf(project))).toEqual({ shop: `-> ${code}/shop` })
    }
    const elsewhere = [{ name: "shop", repository: "github.com/acme/shop", projects: [`Projects/${HIDDEN}`] }]
    expect(result.projects.map((project) => project.elsewhere)).toEqual([elsewhere, []])
  })

  test("is not named where a run is about one that is open", async () => {
    const { file } = await desks(true)
    const result = await order(file, { project: "Acme" })
    expect(JSON.stringify(result)).not.toContain(HIDDEN)
  })
})

/** Two restricted projects: `Vault` names a repository exactly, `Home` its owner. */
async function vaultAndHome() {
  const entries = ["Home", "Vault"].map((name) => ({ name, audience: "restricted" }))
  const desk = await linksDesk(
    { "Projects/Home": ["github.com/acme"], "Projects/Vault": ["github.com/acme/shop"] },
    { areas: [{ name: "Projects", projects: entries }] },
  )
  await cloneOf(desk.code, "shop", "acme/shop")
  await cloneOf(desk.code, "web", "acme/web")
  return desk
}

const CLEARED = { clearance: "restricted" }
const OPENED = { open_places: ["Projects/Home"] }

describe("a project that open_places lets in above the clearance", () => {
  test.each([
    ["after", [CLEARED, OPENED]],
    ["before", [OPENED, CLEARED]],
  ])("has the links that a cleared run gives it, %s such a run", async (_, runs) => {
    const { file, folderOf, code } = await vaultAndHome()
    for (const options of runs) await order(file, {}, { options })
    expect(await contents(folderOf("Projects/Home"))).toEqual({ web: `-> ${code}/web` })
    expect(await contents(folderOf("Projects/Vault"))).toEqual({ shop: `-> ${code}/shop` })
  })

  test("is left alone and told, also where it is the one that is asked for", async () => {
    const { file, folderOf } = await vaultAndHome()
    for (const args of [{}, { project: "Home" }]) {
      const result = await order(file, args, { options: OPENED })
      expect([result.above_clearance, result.projects, result.in_order]).toEqual([["Projects/Home"], [], 0])
    }
    expect(existsSync(folderOf("Projects/Home"))).toBe(false)
    expect(await order(file, {}, { options: CLEARED })).not.toHaveProperty("above_clearance")
  })

  test("is not told where its record would give it no link", async () => {
    const areas = [{ name: "Projects", projects: [{ name: "Home", audience: "restricted" }] }]
    const { file } = await linksDesk({ "Projects/Home": null }, { areas })
    expect(await order(file, {}, { options: OPENED })).not.toHaveProperty("above_clearance")
  })
})

describe("projects of one audience", () => {
  test("give the repository to the one that names it most exactly", async () => {
    const { file, folderOf, code } = await linksDesk({
      "Projects/Acme": ["github.com/acme"],
      "Projects/Shop": ["github.com/acme/shop"],
    })
    await cloneOf(code, "shop", "acme/shop")
    await order(file)
    expect(await contents(folderOf("Projects/Shop"))).toEqual({ shop: `-> ${code}/shop` })
    expect((await order(file, { project: "Acme" })).in_order).toBe(0)
  })
})
