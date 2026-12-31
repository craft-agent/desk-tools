import { afterEach, describe, expect, spyOn, test } from "bun:test"
import { mkdir, rename, symlink } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders, temporaryFolder, withMode } from "../layout/load.testing"
import { realDisk, type Disk } from "../moves/disk"
import { systemError, watched } from "../moves/moves.testing"
import * as search from "../repositories/clones"
import { cloneOf, contents, linksDesk, order } from "./links.testing"

afterEach(removeTemporaryFolders)

/** A desk with a folder for clones that stays and another that a test takes away. */
async function twoPlaces(names = ["github.com/acme"]) {
  const top = await temporaryFolder()
  const [here, drive] = [join(top, "here"), join(top, "drive")]
  await mkdir(here)
  await mkdir(drive)
  const desk = await linksDesk({ "Projects/Acme": names }, { changes: { clones: [here, drive] } })
  return { ...desk, top, here, drive, folder: desk.folderOf() }
}

describe("a folder for clones that is away", () => {
  test("costs no link into it, wanted or not, and is told", async () => {
    const { file, here, drive, folder, top } = await twoPlaces()
    await cloneOf(drive, "shop", "acme/shop")
    await cloneOf(drive, "web", "acme/web")
    await order(file)
    await symlink(join(drive, "gone"), join(folder, "old"))
    const before = await contents(folder)
    await rename(drive, join(top, "unplugged"))
    const result = await order(file)
    expect([result.projects, result.in_order, result.clones_unread]).toEqual([[], 0, [drive]])
    expect(await contents(folder)).toEqual(before)
    expect(here).not.toBe(drive)
  })

  test("keeps the link into it at a wanted name, though another clone is there", async () => {
    const { file, here, drive, folder, top } = await twoPlaces()
    await cloneOf(drive, "shop", "acme/shop")
    await order(file)
    await rename(drive, join(top, "unplugged"))
    await cloneOf(here, "shop", "acme/shop")
    const result = await order(file)
    expect([result.projects, result.in_order]).toEqual([[], 0])
    expect(await contents(folder)).toEqual({ shop: `-> ${join(drive, "shop")}` })
  })

  test("leaves a link to nothing elsewhere to the person", async () => {
    const { file, drive, folder, top } = await twoPlaces()
    await cloneOf(drive, "shop", "acme/shop")
    await mkdir(folder)
    await symlink(join(top, "nowhere"), join(folder, "old"))
    await rename(drive, join(top, "unplugged"))
    expect((await order(file)).projects).toEqual([])
    expect(await contents(folder)).toEqual({ old: `-> ${join(top, "nowhere")}` })
  })

  test("is one that can no longer be listed, too", async () => {
    const { file, drive, folder } = await twoPlaces()
    await cloneOf(drive, "shop", "acme/shop")
    await order(file)
    await symlink(join(drive, "gone"), join(folder, "old"))
    const before = await contents(folder)
    await withMode(drive, 0o100, async () => {
      expect((await order(file)).clones_unread).toEqual([drive])
      expect(await contents(folder)).toEqual(before)
    })
  })
})

describe("the names while not everything was seen", () => {
  const OWNERS = ["github.com/acme", "github.com/beta", "github.com/gamma"]

  test("stay as they are, and are as they should be once all is seen", async () => {
    const { file, here, drive, folder, top } = await twoPlaces(OWNERS)
    await cloneOf(here, "shop", "acme/shop")
    await cloneOf(drive, "shop", "beta/shop")
    await order(file)
    const before = await contents(folder)
    expect(Object.keys(before)).toEqual(["acme--shop", "beta--shop"])
    await rename(drive, join(top, "unplugged"))
    const away = await order(file)
    expect([away.projects, away.in_order]).toEqual([[], 1])
    expect(await contents(folder)).toEqual(before)
    await rename(join(top, "unplugged"), drive)
    expect((await order(file)).in_order).toBe(2)
    expect(await contents(folder)).toEqual(before)
  })

  test("are kept under each that the repository can get, and under no other", async () => {
    const { file, here, drive, folder, top } = await twoPlaces(OWNERS)
    const shop = await cloneOf(here, "shop", "acme/shop")
    const other = await cloneOf(here, "other", "other/other")
    await mkdir(folder)
    for (const name of ["shop", "github.com--acme--shop", "old-name"]) await symlink(shop, join(folder, name))
    await symlink(other, join(folder, "acme--shop"))
    await rename(drive, join(top, "unplugged"))
    const away = await order(file)
    expect(away.projects[0]!.taken_away.map(({ name }) => name)).toEqual(["acme--shop", "old-name"])
    expect([away.projects[0]!.made, away.in_order]).toEqual([[], 2])
    await rename(join(top, "unplugged"), drive)
    await order(file)
    expect(await contents(folder)).toEqual({ shop: `-> ${shop}` })
  })

  test("give a repository nothing where another's link stays under its name", async () => {
    const { file, here, drive, folder, top } = await twoPlaces(OWNERS)
    const shop = await cloneOf(here, "shop", "acme/shop")
    await cloneOf(here, "second", "gamma/acme--shop")
    await mkdir(folder)
    await symlink(shop, join(folder, "acme--shop"))
    await rename(drive, join(top, "unplugged"))
    const away = await order(file)
    expect([away.projects, away.in_order]).toEqual([[], 1])
    expect(await contents(folder)).toEqual({ "acme--shop": `-> ${shop}` })
  })

  test("stay as well where the search stopped", async () => {
    const { file, code, folderOf } = await linksDesk()
    const shop = await cloneOf(code, "shop", "acme/shop")
    await mkdir(folderOf())
    await symlink(shop, join(folderOf(), "acme--shop"))
    const { clones } = await search.findClones([{ given: code, at: code }], await temporaryFolder())
    const spy = spyOn(search, "findClones").mockResolvedValue({ clones, unread: [], incomplete: true })
    try {
      expect((await order(file)).projects).toEqual([])
    } finally {
      spy.mockRestore()
    }
    expect(await contents(folderOf())).toEqual({ "acme--shop": `-> ${shop}` })
  })
})

describe("a mount inside a place", () => {
  test.each([
    ["on the drive of its place", 0n, true],
    ["on a volume of its own", 1n, false],
  ])("is told by the number of a folder that is %s", async (_, shift, goes) => {
    const { file, code, folderOf } = await linksDesk()
    await mkdir(join(code, "drive"))
    await mkdir(folderOf())
    await symlink(join(code, "drive", "gone"), join(folderOf(), "old"))
    const disk: Disk = {
      ...realDisk,
      lstat: async (path) => {
        const stats = await realDisk.lstat(path)
        if (path === join(code, "drive")) stats.dev += shift
        return stats
      },
    }
    await order(file, {}, { disk })
    expect(await contents(folderOf())).toEqual(goes ? {} : { old: `-> ${join(code, "drive", "gone")}` })
  })

  test("that cannot be looked at leaves the link to the person", async () => {
    const { file, code, folderOf } = await linksDesk()
    await mkdir(join(code, "drive"))
    await mkdir(folderOf())
    await symlink(join(code, "drive", "gone"), join(folderOf(), "old"))
    const disk = watched(({ op, path }) => {
      if (op === "lstat" && path === join(code, "drive")) throw systemError("EIO", path)
    })
    expect((await order(file, {}, { disk })).projects).toEqual([])
    expect(Object.keys(await contents(folderOf()))).toEqual(["old"])
  })
})

describe("a place that is reached through a link", () => {
  async function linkedPlace() {
    const top = await temporaryFolder()
    const [real, given] = [join(top, "real"), join(top, "given")]
    await mkdir(real)
    await symlink(real, given)
    const desk = await linksDesk(undefined, { changes: { clones: [given] } })
    return { ...desk, real, given, folder: desk.folderOf() }
  }

  test.each(["real", "given"] as const)("takes a link to nothing below its %s path for one of its own", async (via) => {
    const scene = await linkedPlace()
    await cloneOf(scene.real, "shop", "acme/shop")
    await mkdir(scene.folder)
    await symlink(join(scene[via], "gone"), join(scene.folder, "old"))
    const result = await order(scene.file)
    expect(result.projects[0]!.taken_away).toEqual([{ name: "old", led_to: join(scene[via], "gone") }])
    expect(await contents(scene.folder)).toEqual({ shop: `-> ${join(scene.real, "shop")}` })
  })
})

describe("a search that stopped at its limit", () => {
  test("takes no link away for not being wanted, and makes and replaces still", async () => {
    const { file, code, folderOf } = await linksDesk()
    const shop = await cloneOf(code, "shop", "acme/shop")
    const other = await cloneOf(code, "other", "beta/other")
    const web = await cloneOf(code, "web", "acme/web")
    await mkdir(folderOf())
    for (const [name, target] of [
      ["dead", join(code, "gone")],
      ["extra", other],
      ["shop", other],
    ] as const) {
      await symlink(target, join(folderOf(), name))
    }
    const { clones } = await search.findClones([{ given: code, at: code }], await temporaryFolder())
    const spy = spyOn(search, "findClones").mockResolvedValue({ clones, unread: [], incomplete: true })
    try {
      const result = await order(file)
      expect(result.clones_incomplete).toBe(true)
      expect(result.projects[0]).toMatchObject({
        taken_away: [],
        made: [{ name: "web" }],
        replaced: [{ name: "shop" }],
      })
    } finally {
      spy.mockRestore()
    }
    expect(await contents(folderOf())).toEqual({
      dead: `-> ${join(code, "gone")}`,
      extra: `-> ${other}`,
      shop: `-> ${shop}`,
      web: `-> ${web}`,
    })
  })
})
