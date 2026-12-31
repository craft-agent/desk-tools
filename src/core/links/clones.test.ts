import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, rename, rm, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders, temporaryFolder } from "../layout/load.testing"
import { faulty, watched } from "../moves/moves.testing"
import { cloneOf, contents, linksDesk, order } from "./links.testing"

afterEach(removeTemporaryFolders)

/** A template, whose copies still have its remote. */
const TEMPLATE = "acme/starter"
const ASIDE = ".unlinking-000000000001"
const ONLY_LINK = "it is the only link to a clone, and was left"

const to = (path: string) => `-> ${path}`

/** A desk with a clone of the template at each path, and the folder of `Acme`'s links made. */
async function copies(...paths: string[]) {
  const desk = await linksDesk()
  const clones: string[] = []
  for (const path of paths) clones.push(await cloneOf(desk.code, path, TEMPLATE))
  const folder = desk.folderOf()
  await mkdir(folder)
  const link = (name: string, target: string) => symlink(target, join(folder, name))
  return { ...desk, folder, clones, link }
}

describe("each clone of a repository", () => {
  test.each(["crafts", "zine"])("has a link, the one in the folder of its name by that, beside %s", async (other) => {
    const { file, folder, clones } = await copies("starter", other)
    const [starter, further] = clones
    const [project] = (await order(file)).projects
    expect(project!.made.map(({ name, clone }) => [name, clone])).toEqual([
      ["starter", starter!],
      [other, further!],
    ])
    expect(await contents(folder)).toEqual({ starter: to(starter!), [other]: to(further!) })
    const again = await order(file)
    expect([again.projects, again.in_order]).toEqual([[], 2])
  })

  test("has one by the order of the places where none lies in such a folder", async () => {
    const top = await temporaryFolder()
    const places = [join(top, "z"), join(top, "a")]
    const first = await cloneOf(places[0]!, "templates", TEMPLATE)
    const other = await cloneOf(places[1]!, "crafts", TEMPLATE)
    const { file, folderOf } = await linksDesk(undefined, { changes: { clones: places } })
    await order(file)
    expect(await contents(folderOf())).toEqual({ starter: to(first), crafts: to(other) })
  })

  test("keeps a link by hand, and has the one by the repository's name put right", async () => {
    const { file, folder, clones, link } = await copies("starter", "crafts")
    const [starter, crafts] = clones
    await link("starter", crafts!)
    for (const args of [{ check: true }, {}]) {
      const [project] = (await order(file, args)).projects
      expect(project!.made.map(({ name }) => name)).toEqual(["crafts"])
      expect(project!.replaced.map(({ name, led_to }) => [name, led_to])).toEqual([["starter", crafts!]])
    }
    expect(await contents(folder)).toEqual({ starter: to(starter!), crafts: to(crafts!) })
  })

  test("in folders of one name has one link between two, and keeps the other's by hand", async () => {
    const { file, folder, clones, link } = await copies("a/starter", "b/starter")
    const [first, other] = clones
    await link("extra", first!)
    await link("mine", other!)
    await link("spare", other!)
    const [project] = (await order(file)).projects
    expect(project!.taken_away.map(({ name }) => name)).toEqual(["extra", "mine"])
    expect(await contents(folder)).toEqual({ starter: to(first!), spare: to(other!) })
    const again = await order(file)
    expect([again.projects, again.in_order]).toEqual([[], 2])
  })

  test("gets no link by a folder's name that is not its alone or not plain, and keeps one by hand", async () => {
    const { file, code, folder, clones, link } = await copies("starter", "old/web", "x/crafts", "y/crafts", "spare ")
    const web = await cloneOf(code, "web", "acme/web")
    const [starter, inWeb, shared, , spaced] = clones
    await link("kept", inWeb!)
    await link("also", shared!)
    await link("mine", spaced!)
    const result = await order(file)
    expect(result.projects[0]!.made.map(({ name }) => name)).toEqual(["starter", "web"])
    expect(result.in_order).toBe(5)
    expect(await contents(folder)).toEqual({
      starter: to(starter!),
      web: to(web),
      kept: to(inWeb!),
      also: to(shared!),
      mine: to(spaced!),
    })
  })

  test("of two in folders of its name is linked by it where the repository's link has the owner", async () => {
    const { file, code, folderOf } = await linksDesk({ "Projects/Acme": ["github.com/acme", "github.com/beta"] })
    const first = await cloneOf(code, "a/starter", TEMPLATE)
    const other = await cloneOf(code, "b/starter", TEMPLATE)
    const beta = await cloneOf(code, "c/starter", "beta/starter")
    await mkdir(folderOf())
    await symlink(other, join(folderOf(), "acme--starter"))
    await order(file)
    expect(await contents(folderOf())).toEqual({
      "acme--starter": to(other),
      "beta--starter": to(beta),
      starter: to(first),
    })
  })

  test("loses no link and gets no second one while a place is away", async () => {
    const top = await temporaryFolder()
    const [here, drive] = [join(top, "here"), join(top, "drive")]
    const crafts = await cloneOf(here, "crafts", TEMPLATE)
    const starter = await cloneOf(drive, "starter", TEMPLATE)
    const { file, folderOf } = await linksDesk(undefined, { changes: { clones: [here, drive] } })
    await order(file)
    await rename(drive, join(top, "unplugged"))
    const away = await order(file)
    expect([away.projects, away.in_order]).toEqual([[], 1])
    expect(await contents(folderOf())).toEqual({ starter: to(starter), crafts: to(crafts) })
    await rm(join(folderOf(), "starter"))
    expect((await order(file)).projects).toEqual([])
    expect(await contents(folderOf())).toEqual({ crafts: to(crafts) })
  })

  test("keeps its link as that of its own repository once it has a remote of its own", async () => {
    const { file, folder, clones } = await copies("starter", "crafts")
    await order(file)
    const before = await contents(folder)
    const settings = `[remote "origin"]\n\turl = https://github.com/acme/crafts.git\n`
    await writeFile(join(clones[1]!, ".git", "config"), settings)
    const result = await order(file)
    expect([result.projects, result.in_order]).toEqual([[], 2])
    expect(await contents(folder)).toEqual(before)
  })
})

describe("no run leaves a clone without the last link that led to it", () => {
  test("where the other one's name is the person's", async () => {
    const { file, folder, clones, link } = await copies("starter", "crafts")
    await link("starter", clones[1]!)
    await writeFile(join(folder, "crafts"), "mine")
    for (const args of [{ check: true }, {}]) {
      const result = await order(file, args)
      expect(result.projects[0]).toMatchObject({ made: [], replaced: [], failed: [], taken: [{ name: "crafts" }] })
      expect(result.in_order).toBe(1)
    }
    expect(await contents(folder)).toEqual({ starter: to(clones[1]!), crafts: "mine" })
  })

  test("where the other one's link cannot be made", async () => {
    const { file, folder, clones, link } = await copies("starter", "crafts")
    await link("starter", clones[1]!)
    const { disk } = faulty(({ op, path }) => op === "symlink" && path === join(folder, "crafts"), "EACCES")
    const [project] = (await order(file, {}, { disk })).projects
    expect(project!.failed).toEqual([
      { name: "crafts", why: "EACCES" },
      { name: "starter", why: ONLY_LINK },
    ])
    expect(await contents(folder)).toEqual({ starter: to(clones[1]!) })
  })

  test("where each has the other's name", async () => {
    const { file, folder, clones, link } = await copies("starter", "crafts")
    await link("starter", clones[1]!)
    await link("crafts", clones[0]!)
    const result = await order(file)
    expect([result.projects, result.in_order]).toEqual([[], 2])
    expect(await contents(folder)).toEqual({ starter: to(clones[1]!), crafts: to(clones[0]!) })
  })

  test("where one name is free only once another link is made", async () => {
    const { file, folder, clones, link } = await copies("starter", "crafts", "older")
    const [starter, crafts, older] = clones
    await link("starter", crafts!)
    await link("crafts", older!)
    for (const args of [{ check: true }, {}]) {
      const [project] = (await order(file, args)).projects
      expect(project!.replaced.map(({ name }) => name)).toEqual(["crafts", "starter"])
      expect(project!.failed).toEqual([])
    }
    expect(await contents(folder)).toEqual({ starter: to(starter!), crafts: to(crafts!), older: to(older!) })
  })

  test("where a link goes by way of another in the folder", async () => {
    const { file, folder, clones, link } = await copies("starter", "spare ")
    await link("first", clones[1]!)
    await link("second", "first")
    for (const args of [{ check: true }, {}]) {
      const [project] = (await order(file, args)).projects
      expect(project!.taken_away.map(({ name }) => name)).toEqual(["second"])
      expect(project!.failed).toEqual([])
    }
    expect(await contents(folder)).toEqual({ starter: to(clones[0]!), first: to(clones[1]!) })
  })

  test("where an interrupted run left it under a private name", async () => {
    const { file, folder, clones, link } = await copies("starter", "spare ")
    await link(ASIDE, clones[1]!)
    const [project] = (await order(file)).projects
    expect(project!.failed).toEqual([{ name: ASIDE, why: ONLY_LINK }])
    expect(await contents(folder)).toEqual({ starter: to(clones[0]!), [ASIDE]: to(clones[1]!) })
  })

  test("where the run dies before any of its steps", async () => {
    const scene = async () => {
      const made = await copies("starter", "crafts")
      await made.link("starter", made.clones[1]!)
      return made
    }
    let steps = 0
    await order((await scene()).file, {}, { disk: watched(() => void (steps += 1)) })
    for (let nth = 1; nth <= steps; nth += 1) {
      const { file, folder, clones } = await scene()
      const { disk } = faulty((coming) => coming.nth >= nth)
      await order(file, {}, { disk }).catch(() => {})
      expect([nth, Object.values(await contents(folder))]).toEqual([nth, expect.arrayContaining([to(clones[1]!)])])
      await order(file)
      expect(await contents(folder)).toEqual({ starter: to(clones[0]!), crafts: to(clones[1]!) })
    }
  })
})

describe("a further clone beside a project that is closed to the caller", () => {
  const answered = async (withHidden: boolean) => {
    const records = {
      "Projects/Acme": ["github.com/acme"],
      ...(withHidden && { "Projects/Merger": ["github.com/acme/starter"] }),
    }
    const entries = withHidden ? [{ name: "Merger", audience: "restricted" }] : []
    const desk = await linksDesk(records, { areas: [{ name: "Projects", projects: entries }] })
    await cloneOf(desk.code, "starter", TEMPLATE)
    await cloneOf(desk.code, "crafts", TEMPLATE)
    const open = [await order(desk.file, { check: true })]
    const cleared = await order(desk.file, {}, { options: { clearance: "restricted" } })
    open.push(await order(desk.file))
    const said = JSON.stringify(open).replaceAll(desk.code, "<code>").replaceAll(desk.root, "<root>")
    return { said, cleared }
  }

  test("is told of it by nothing, while a cleared one is told of both links", async () => {
    const [with_, without] = [await answered(true), await answered(false)]
    expect(with_.said).not.toContain("Merger")
    expect(with_.said).toBe(without.said.replaceAll(/("in_order_projects":\d+)/g, '$1,"left_out":["Projects"]'))
    const acme = with_.cleared.projects.find(({ project }) => project === "Projects/Acme")!
    expect(acme.elsewhere.map(({ name, projects }) => [name, projects])).toEqual([
      ["crafts", ["Projects/Merger"]],
      ["starter", ["Projects/Merger"]],
    ])
  })
})
