import { afterEach, describe, expect, test } from "bun:test"
import { lstat, mkdir, readlink, symlink, writeFile } from "node:fs/promises"
import { join, relative } from "node:path"
import { kindOf } from "../items/kind"
import { removeTemporaryFolders, temporaryFolder } from "../layout/load.testing"
import { snapshot } from "../check/check.testing"
import { cloneOf, contents, linksDesk, order } from "./links.testing"

afterEach(removeTemporaryFolders)

type Scene = { at: string; folder: string; code: string; outside: string }

/** What lies under a name before the run, and whether it may go. */
const ENTRIES: [string, "goes" | "stays", (scene: Scene) => Promise<unknown>][] = [
  ["a link to a clone of another repository", "goes", ({ at, code }) => symlink(join(code, "other"), at)],
  ["a link to nothing below a place", "goes", ({ at, code }) => symlink(join(code, "gone"), at)],
  [
    "a relative link to nothing below a place",
    "goes",
    ({ at, folder, code }) => symlink(relative(folder, join(code, "gone")), at),
  ],
  ["a link to nothing deep in a place", "goes", ({ at, code }) => symlink(join(code, "plain", "deep", "gone"), at)],
  [
    "a link to nothing below a file in a place",
    "goes",
    async ({ at, code }) => {
      await writeFile(join(code, "file"), "text")
      await symlink(join(code, "file", "gone"), at)
    },
  ],
  [
    "a link to nothing by way of a link in a place",
    "stays",
    async ({ at, code, outside }) => {
      await symlink(outside, join(code, "way"))
      await symlink(join(code, "way", "gone"), at)
    },
  ],
  [
    "a link to nothing by way of a link to nothing in a place",
    "stays",
    async ({ at, code, outside }) => {
      await symlink(join(outside, "nowhere"), join(code, "way"))
      await symlink(join(code, "way", "gone"), at)
    },
  ],
  [
    "a link to nothing whose text goes back up in a place",
    "stays",
    ({ at, code }) => symlink(`${code}/plain/../gone`, at),
  ],
  ["a link to nothing outside the places", "stays", ({ at, outside }) => symlink(join(outside, "gone"), at)],
  ["a link that leaves a place by its text", "stays", ({ at, code }) => symlink(`${code}/../gone-elsewhere`, at)],
  ["a link to a folder elsewhere", "stays", ({ at, outside }) => symlink(outside, at)],
  ["a link to a folder in a clone", "stays", ({ at, code }) => symlink(join(code, "shop", "src"), at)],
  ["a link to a file", "stays", ({ at, outside }) => symlink(join(outside, "notes"), at)],
  ["a link to a folder that is no clone", "stays", ({ at, code }) => symlink(join(code, "plain"), at)],
  ["a link to itself", "stays", ({ at }) => symlink(at, at)],
  ["a file", "stays", ({ at }) => writeFile(at, "mine")],
  ["a folder", "stays", ({ at }) => mkdir(join(at, "deep"), { recursive: true })],
]

/** A project that names one repository, whose clone is there, beside a clone that is not its own. */
async function scene(name: string, make: (scene: Scene) => Promise<unknown>) {
  const desk = await linksDesk({ "Projects/Acme": ["github.com/acme/shop"] })
  const outside = await temporaryFolder()
  await writeFile(join(outside, "notes"), "mine")
  await cloneOf(desk.code, "shop", "acme/shop")
  await cloneOf(desk.code, "other", "beta/other")
  await mkdir(join(desk.code, "shop", "src"))
  await mkdir(join(desk.code, "plain"))
  const folder = desk.folderOf()
  await mkdir(folder)
  await make({ at: join(folder, name), folder, code: desk.code, outside })
  return { ...desk, folder, at: join(folder, name), shop: join(desk.code, "shop") }
}

const said = async (at: string) => readlink(at).catch(() => undefined)

describe("an entry under the name of a wanted link", () => {
  test.each(ENTRIES)("that is %s %s", async (_, fate, make) => {
    const { file, folder, at, shop } = await scene("shop", make)
    const before = await said(at)
    const by = kindOf(await lstat(at))
    const entry = await snapshot(folder, "shop")
    const result = await order(file)
    const [project] = result.projects
    if (fate === "stays") {
      const taken = { name: "shop", repository: "github.com/acme/shop", by, ...(before && { leads_to: before }) }
      expect(project!.taken).toEqual([taken])
      expect(project).toMatchObject({ made: [] })
      expect(await snapshot(folder, "shop")).toEqual(entry)
      expect(result.in_order).toBe(0)
      return
    }
    const link = { name: "shop", repository: "github.com/acme/shop", clone: shop, led_to: before! }
    expect(project).toMatchObject({ replaced: [link], made: [], taken: [], failed: [] })
    expect(await contents(folder)).toEqual({ shop: `-> ${shop}` })
    expect(result.in_order).toBe(1)
  })
})

describe("an entry under a name that no link wants", () => {
  test.each(ENTRIES)("that is %s %s", async (_, fate, make) => {
    const { file, folder, at, shop } = await scene("old", make)
    const before = await said(at)
    const entry = await snapshot(folder, "old")
    const [project] = (await order(file)).projects
    expect(project!.made).toEqual([{ name: "shop", repository: "github.com/acme/shop", clone: shop }])
    expect(project!.taken).toEqual([])
    if (fate === "stays") {
      expect(project!.taken_away).toEqual([])
      expect(await snapshot(folder, "old")).toEqual(entry)
      return
    }
    expect(project!.taken_away).toEqual([{ name: "old", led_to: before! }])
    expect(await contents(folder)).toEqual({ shop: `-> ${shop}` })
  })
})

describe("a right link", () => {
  test.each<[string, (scene: Scene) => Promise<unknown>]>([
    ["absolute", ({ at, code }) => symlink(join(code, "shop"), at)],
    ["relative", ({ at, folder, code }) => symlink(relative(folder, join(code, "shop")), at)],
    [
      "to the clone by another link",
      async ({ at, code, outside }) => {
        await symlink(code, join(outside, "way"))
        await symlink(join(outside, "way", "shop"), at)
      },
    ],
  ])("stays untouched when it is %s", async (_, make) => {
    const { file, folder } = await scene("shop", make)
    const entry = await snapshot(folder)
    const result = await order(file)
    expect([result.projects, result.in_order, result.in_order_projects]).toEqual([[], 1, 1])
    expect(await snapshot(folder)).toEqual(entry)
  })

  test("is one that a second run leaves as it is", async () => {
    const { file, folder } = await scene("old", ({ at, code }) => symlink(join(code, "gone"), at))
    await order(file)
    const before = await snapshot(folder)
    const result = await order(file)
    expect([result.projects, result.in_order]).toEqual([[], 1])
    expect(await snapshot(folder)).toEqual(before)
  })
})

describe("a name that the volume takes for a wanted one", () => {
  test("holds it where the volume folds case, and is another name where it does not", async () => {
    const { file, folder, shop, code } = await scene("SHOP", ({ at, code }) => symlink(join(code, "other"), at))
    const folds = await snapshot(folder, "shop").then(
      () => true,
      () => false,
    )
    const [project] = (await order(file)).projects
    if (folds) expect(project!.replaced).toMatchObject([{ name: "shop", led_to: join(code, "other") }])
    else expect(project!.taken_away).toMatchObject([{ name: "SHOP" }])
    expect(await contents(folder)).toEqual({ shop: `-> ${shop}` })
  })
})
