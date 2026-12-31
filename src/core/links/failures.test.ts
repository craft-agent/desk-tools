import { afterEach, describe, expect, test } from "bun:test"
import { lstat, mkdir, readlink, rm, symlink, unlink } from "node:fs/promises"
import { basename, join } from "node:path"
import { removeTemporaryFolders } from "../layout/load.testing"
import { realDisk, type Disk } from "../moves/disk"
import { systemError, watched } from "../moves/moves.testing"
import { cloneOf, contents, order } from "./links.testing"
import { before, MINE, scene, writeMine } from "./meddled.testing"

afterEach(removeTemporaryFolders)

/** A disk that fails the operations that `when` takes, with this code. */
const failing = (when: Parameters<typeof before>[0], code: string): Disk =>
  watched((coming) => {
    if (when(coming)) throw systemError(code, coming.path)
  })

const failedOf = async (run: ReturnType<typeof order>) => (await run).projects.flatMap(({ failed }) => failed)

const isAt = (op: string, path: string) => (coming: { op: string; path: string }) =>
  coming.op === op && coming.path === path

describe("a failure of the system", () => {
  test("to make one link is told by its name, and holds up no other", async () => {
    const { file, folder, code, right } = await scene("make")
    const more = await cloneOf(code, "api", "acme/api")
    const disk = failing(isAt("symlink", join(folder, "api")), "EACCES")
    expect(await failedOf(order(file, {}, { disk }))).toEqual([{ name: "api", why: "EACCES" }])
    expect(await contents(folder)).toEqual(right)
    await order(file)
    expect((await contents(folder)).api).toBe(`-> ${more}`)
  })

  test.each([
    ["the folder cannot be made", "mkdir", "EROFS", [{ name: "shop", why: "EROFS" }]],
    ["the folder cannot be listed", "readdir", "EACCES", [{ why: "EACCES" }]],
  ] as const)("is told where %s", async (_, op, code, failed) => {
    const { file, folder } = await scene("make")
    if (op === "mkdir") await rm(folder, { recursive: true })
    const disk = failing((coming) => coming.op === op, code)
    const told = await failedOf(order(file, {}, { disk }))
    expect(told.slice(0, failed.length)).toEqual([...failed])
  })

  test.each([
    ["rename", "EPERM"],
    ["unlink", "EPERM"],
  ] as const)("at %s leaves the link as it was, and it is told", async (op, code) => {
    const { file, folder, name } = await scene("take away")
    const before_ = await contents(folder)
    let failed = false
    const disk = failing((coming) => !failed && coming.op === op && (failed = true), code)
    expect(await failedOf(order(file, {}, { disk }))).toEqual([{ name, why: code }])
    expect(await contents(folder)).toEqual(before_)
  })

  test("at every removal tells where the link lies, which the next run puts right", async () => {
    const { file, folder, right } = await scene("take away")
    const disk = failing((coming) => coming.op === "unlink", "EPERM")
    const [{ why }] = await failedOf(order(file, {}, { disk }))
    expect(why).toStartWith(`EPERM; putting it back failed: EPERM; what was there lies at ${folder}/.unlinking-`)
    await order(file)
    expect(await contents(folder)).toEqual(right)
  })

  test("to look at what was moved aside gives it back, and is told", async () => {
    const { file, folder, name } = await scene("take away")
    const before_ = await contents(folder)
    // The first look at a private name is whether it is free, the second at what arrived there.
    let looks = 0
    const isArrival = ({ op, path }: { op: string; path: string }) =>
      op === "lstat" && basename(path).startsWith(".unlinking-") && (looks += 1) === 2
    expect(await failedOf(order(file, {}, { disk: failing(isArrival, "EIO") }))).toEqual([{ name, why: "EIO" }])
    expect(await contents(folder)).toEqual(before_)
  })

  test("to look at an entry leaves it to the person", async () => {
    const { file, folder, name } = await scene("replace")
    const before_ = await contents(folder)
    const disk = failing(isAt("lstat", join(folder, name)), "EIO")
    const [project] = (await order(file, {}, { disk })).projects
    expect(project!.taken).toEqual([{ name, repository: "github.com/acme/shop" }])
    expect(project!.failed).toEqual([])
    expect(await contents(folder)).toEqual(before_)
  })

  test("at a rename that was done all the same is none", async () => {
    const { file, folder, right } = await scene("take away")
    let failed = false
    const disk: Disk = {
      ...realDisk,
      rename: async (from, to) => {
        await realDisk.rename(from, to)
        failed = true
        throw systemError("EIO", from)
      },
    }
    expect((await order(file, {}, { disk })).projects[0]!.taken_away).toHaveLength(1)
    expect(failed).toBe(true)
    expect(await contents(folder)).toEqual(right)
  })

  test("is none where the private name is gone by the time it is removed", async () => {
    const { file, folder, right } = await scene("take away")
    const disk: Disk = {
      ...realDisk,
      unlink: async (path) => {
        await unlink(path)
        await realDisk.unlink(path)
      },
    }
    expect((await order(file, {}, { disk })).projects[0]!.taken_away).toHaveLength(1)
    expect(await contents(folder)).toEqual(right)
  })

  test("is told where no private name is free", async () => {
    const { file, folder, name } = await scene("take away")
    const before_ = await contents(folder)
    const taken = await lstat(folder, { bigint: true })
    const disk: Disk = {
      ...realDisk,
      lstat: (path) => (basename(path).startsWith(".unlinking-") ? Promise.resolve(taken) : realDisk.lstat(path)),
    }
    expect(await failedOf(order(file, {}, { disk }))).toEqual([{ name, why: "no private name is free to move it to" }])
    expect(await contents(folder)).toEqual(before_)
  })
})

describe("what an interrupted run left under a private name", () => {
  const PRIVATE = [1, 2, 3, 4].map((at) => `.unlinking-00000000000${at}`)

  test("goes where it is a link to a clone or to nothing, and stays where it is the person's", async () => {
    const { file, folder, shop, code, outside, right } = await scene("make")
    const [toClone, toNothing, elsewhere, mine] = PRIVATE.map((name) => join(folder, name))
    await symlink(shop, toClone!)
    await symlink(join(code, "gone"), toNothing!)
    await symlink(outside, elsewhere!)
    await writeMine(mine!)
    expect((await order(file, { check: true })).projects[0]!.taken_away).toEqual([])
    const result = await order(file)
    expect(result.projects[0]).toMatchObject({ taken: [], taken_away: [], failed: [] })
    expect(await contents(folder)).toEqual({ ...right, [PRIVATE[2]!]: `-> ${outside}`, [PRIVATE[3]!]: MINE })
  })

  test("is told where it cannot go", async () => {
    const { file, folder, shop } = await scene("make")
    await symlink(shop, join(folder, PRIVATE[0]!))
    const disk = failing(({ op, path }) => op === "rename" && basename(path) === PRIVATE[0], "EPERM")
    expect(await failedOf(order(file, {}, { disk }))).toEqual([{ name: PRIVATE[0], why: "EPERM" }])
  })

  test("is told where it changed meanwhile", async () => {
    const { file, folder, shop, outside } = await scene("make")
    const at = join(folder, PRIVATE[0]!)
    await symlink(shop, at)
    const disk = before(isAt("rename", at), async () => {
      await rm(at)
      await symlink(outside, at)
    })
    expect(await failedOf(order(file, {}, { disk }))).toEqual([
      { name: PRIVATE[0], why: "it changed meanwhile and was left" },
    ])
    expect(await readlink(at)).toBe(outside)
  })

  test("is left in a project that is left alone", async () => {
    const { file, root, folder, shop } = await scene("make")
    await symlink(shop, join(folder, PRIVATE[0]!))
    await rm(join(root, "cards/Projects/Acme.json"))
    await order(file)
    expect(await readlink(join(folder, PRIVATE[0]!))).toBe(shop)
  })
})

describe("a link that is removed while a change waits", () => {
  test.each(["replace", "take away"] as const)("is no failure of a run that is to %s it", async (change) => {
    const { file, folder, name, right } = await scene(change)
    const at = join(folder, name)
    const disk = before(isAt("rename", at), () => rm(at))
    expect(await failedOf(order(file, {}, { disk }))).toEqual([])
    expect(await contents(folder)).toEqual(right)
  })
})

describe("a link that changes its mind about what it is", () => {
  test("is not removed when its target has become a person's folder", async () => {
    const { file, folder, code } = await scene("take away")
    const at = join(folder, "old")
    const disk = before(isAt("rename", at), () => mkdir(join(code, "gone")))
    expect(await failedOf(order(file, {}, { disk }))).toEqual([
      { name: "old", why: "it changed meanwhile and was left" },
    ])
    expect(await readlink(at)).toBe(join(code, "gone"))
  })
})

describe("a cancellation", () => {
  test("ends between two links, with those before it made", async () => {
    const { file, folder, code } = await scene("make")
    await cloneOf(code, "api", "acme/api")
    const cancel = new AbortController()
    const disk = watched(
      () => {},
      ({ op }) => {
        if (op === "symlink") cancel.abort()
      },
    )
    await expect(order(file, {}, { disk, signal: cancel.signal })).rejects.toThrow()
    expect(Object.keys(await contents(folder)).sort()).toEqual(["api", "web"])
  })

  test("before the run changes nothing", async () => {
    const { file, folder } = await scene("take away")
    const before_ = await contents(folder)
    await expect(order(file, {}, { signal: AbortSignal.abort() })).rejects.toThrow()
    expect(await contents(folder)).toEqual(before_)
  })
})
