import { afterEach, describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { chmod, link, lstat, mkdir, readdir, symlink } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders } from "../layout/load.testing"
import { put } from "../writes/writes.testing"
import { eraseBox, realEraseDisk, type EraseDisk } from "./erase"
import { erase, makeBox, seenIn, watchedDisk, wholeOf } from "./erase.testing"

afterEach(removeTemporaryFolders)

const modeOf = async (path: string) => (await lstat(path)).mode & 0o7777

/** A walk that ended at a path of the box with nothing of it deleted. */
const untouched = (path: string, why: string) => ({ path, why, untouched: true })

describe("deleting a box", () => {
  test("takes everything with it, however deep and however many", async () => {
    const { trash, at, item } = await makeBox()
    await put(item, `job/${"deep/".repeat(40)}end`)
    // More than are listed at once.
    for (let index = 0; index < 300; index += 1) await put(item, `job/many/${index}`)
    await mkdir(join(item, "job/empty"))
    await put(item, "job/cafe\u0301 ü/a")
    const before = process.cwd()

    expect(await erase(at)).toBeUndefined()
    expect(await readdir(trash)).toEqual([])
    expect(process.cwd()).toBe(before)
  })

  test("takes a box whole where an entry goes away between the listing of its folder and its turn", async () => {
    const { trash, at, item } = await makeBox()
    await put(item, "job/a")
    await put(item, "job/b")
    const { disk } = watchedDisk({
      names: (most, skip) => {
        const names = realEraseDisk.names(most, skip)
        if (names.includes("a")) realEraseDisk.unlink("a")
        return names
      },
    })

    expect(await erase(at, { disk })).toBeUndefined()
    expect(await readdir(trash)).toEqual([])
  })

  test("asks the disk to change nothing but the box and what is below it", async () => {
    const { at, item } = await makeBox()
    await put(item, "job/sub/a")
    await chmod(join(item, "job/sub"), 0o500)
    const { disk, asked } = watchedDisk()

    await erase(at, { disk })
    expect(asked.filter(({ path }) => path !== at && !path.startsWith(`${at}/`))).toEqual([])
    expect(asked.map(({ op }) => op)).toContain("chmod")
    expect(asked.at(-2)).toEqual({ op: "unlink", path: join(at, "record.json") })
    expect(asked.at(-1)).toEqual({ op: "rmdir", path: at })
  })

  test("removes links and leaves what they lead to, a folder, a file and a hard link alike", async () => {
    const { at, item, outside } = await makeBox()
    await mkdir(join(item, "job"))
    await symlink(outside, join(item, "job/to-folder"))
    await symlink(join(outside, "kept.txt"), join(item, "job/to-file"))
    await symlink("../../../outside", join(item, "job/relative"))
    await link(join(outside, "kept.txt"), join(item, "job/hard"))
    await chmod(outside, 0o500)
    const before = await wholeOf(outside)

    expect(await erase(at)).toBeUndefined()
    expect(await wholeOf(outside)).toEqual(before)
    expect(await modeOf(outside)).toBe(0o500)
    await chmod(outside, 0o700)
  })

  test("empties folders that may not be written", async () => {
    const { trash, at, item } = await makeBox()
    await put(item, "modules/pkg/lib/index.js")
    await chmod(join(item, "modules/pkg/lib"), 0o555)
    await chmod(join(item, "modules/pkg"), 0o555)
    await chmod(join(item, "modules"), 0o555)
    await chmod(at, 0o500)

    expect(await erase(at)).toBeUndefined()
    expect(await readdir(trash)).toEqual([])
  })

  test.each([0o000, 0o600])("changes no mode of a folder that cannot be entered (%i)", async (mode) => {
    const { at, item } = await makeBox()
    await put(item, "job/shut/a")
    const compared = await seenIn(at)
    await chmod(join(item, "job/shut"), mode)

    expect(await erase(at, { compared })).toEqual(untouched("item/job/shut", "EACCES"))
    expect(await modeOf(join(item, "job/shut"))).toBe(mode)
    expect(existsSync(join(at, "record.json"))).toBe(true)
    await chmod(join(item, "job/shut"), 0o700)
  })

  test("says that something is deleted where it stopped later", async () => {
    const { at, item } = await makeBox()
    await put(item, "job/a")
    await put(item, "job/held")
    let gone = 0
    const { disk } = watchedDisk({
      unlink: (name) => {
        if (gone === 1) throw Object.assign(new Error(name), { code: "EPERM" })
        realEraseDisk.unlink(name)
        gone += 1
      },
    })
    expect(await erase(at, { disk })).toMatchObject({ why: "EPERM", untouched: false })
    expect(existsSync(join(at, "record.json"))).toBe(true)
  })
})

describe("a file that a leftover is a name of", () => {
  async function leftover() {
    const made = await makeBox()
    await put(made.item, "moved.txt", "the only text")
    await link(join(made.item, "moved.txt"), join(made.outside, "moved.txt"))
    const { dev, ino } = await lstat(join(made.item, "moved.txt"), { bigint: true })
    return { ...made, file: `${dev}:${ino}` }
  }

  test("loses the name in the box while it has another", async () => {
    const { at, outside, file } = await leftover()
    expect(await erase(at, { leftover: file })).toBeUndefined()
    expect(existsSync(join(outside, "moved.txt"))).toBe(true)
  })

  test("keeps the name in the box where that is its last one", async () => {
    const { at, item, outside, file } = await leftover()
    const { disk } = watchedDisk({
      names: (most, skip) => {
        realEraseDisk.unlink(join(outside, "moved.txt"))
        disk.names = realEraseDisk.names
        return realEraseDisk.names(most, skip)
      },
    })
    expect(await erase(at, { disk, leftover: file })).toEqual(
      untouched("item/moved.txt", "is the only name of its file by now"),
    )
    expect(existsSync(join(item, "moved.txt"))).toBe(true)
  })

  test("keeps one of two names in the box and none outside", async () => {
    const { at, item, outside, file } = await leftover()
    await link(join(item, "moved.txt"), join(at, "second"))
    realEraseDisk.unlink(join(outside, "moved.txt"))

    expect(await erase(at, { leftover: file })).toMatchObject({ why: "is the only name of its file by now" })
    const names = [join(item, "moved.txt"), join(at, "second")].filter((path) => existsSync(path))
    expect(names).toHaveLength(1)
  })
})

describe("a folder of another volume", () => {
  const onOtherVolume = (mounted: string): EraseDisk => ({
    ...realEraseDisk,
    lstat: (name) => {
      const stats = realEraseDisk.lstat(name)
      if (name === mounted) stats.dev += 1n
      return stats
    },
  })

  test("stays with all that is above it, and the box keeps its record", async () => {
    const { at, item } = await makeBox()
    await put(item, "job/mounted/precious")

    expect(await erase(at, { disk: onOtherVolume("mounted") })).toEqual(
      untouched("item/job/mounted", "holds a folder of another volume"),
    )
    expect(existsSync(join(item, "job/mounted/precious"))).toBe(true)
    expect(existsSync(join(at, "record.json"))).toBe(true)
  })

  test("is told by the system's mount points as well, where it has the box's device number", async () => {
    const { at, item } = await makeBox()
    await put(item, "job/bound/precious")
    const disk: EraseDisk = { ...realEraseDisk, mountPoints: () => new Set([join(item, "job/bound")]) }

    expect(await erase(at, { disk })).toEqual(untouched("item/job/bound", "holds a folder of another volume"))
    expect(existsSync(join(item, "job/bound/precious"))).toBe(true)
  })

  test.skipIf(!existsSync("/proc/self/mountinfo"))("is named by the mount points that the system gives", () => {
    const mounts = realEraseDisk.mountPoints()
    expect([mounts.has("/"), mounts.has("/proc")]).toEqual([true, true])
  })

  test("is not entered where the box itself is one", async () => {
    const { at, item } = await makeBox()
    await put(item, "a")
    const { dev, ino } = await lstat(at, { bigint: true })
    const mounted = { at, id: `${dev + 1n}:${ino}` }
    const options = { disk: onOtherVolume(".emptying-000000000000"), compared: await seenIn(at) }

    expect(await eraseBox(mounted, "record.json", options)).toEqual(untouched("", "holds a folder of another volume"))
    expect(existsSync(join(item, "a"))).toBe(true)
  })
})

test("a box that is another folder by then is left alone", async () => {
  const { at, item } = await makeBox()
  await put(item, "a")
  const other = { at, id: "1:1" }
  const found = await eraseBox(other, "record.json", { compared: await seenIn(at) })
  expect(found).toEqual(untouched("", "changed while it was being deleted"))
  expect(existsSync(join(item, "a"))).toBe(true)
})

test("an interrupt that comes before it begins leaves everything", async () => {
  const { at, item } = await makeBox()
  await put(item, "a")
  expect(await erase(at, { signal: AbortSignal.abort() })).toMatchObject({ untouched: true, interrupted: true })
  expect(existsSync(join(item, "a"))).toBe(true)
})

test("an interrupt ends it between two entries, and leaves the record", async () => {
  const { at, item } = await makeBox()
  for (let index = 0; index < 600; index += 1) await put(item, `job/${index}`)
  const controller = new AbortController()
  const before = process.cwd()
  let gone = 0
  const { disk } = watchedDisk({
    unlink: (name) => {
      realEraseDisk.unlink(name)
      if ((gone += 1) === 300) controller.abort()
    },
  })
  expect(await erase(at, { disk, signal: controller.signal })).toEqual({
    path: "",
    why: "interrupted",
    untouched: false,
    interrupted: true,
  })
  expect(process.cwd()).toBe(before)
  expect(existsSync(join(at, "record.json"))).toBe(true)
  const left = (await readdir(join(item, "job"))).length
  expect(left).toBeGreaterThan(0)
  expect(left).toBeLessThan(400)
  expect(await erase(at)).toBeUndefined()
})
