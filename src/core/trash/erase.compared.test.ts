import { afterEach, describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { chmod, lstat, mkdir, readdir, readFile, rm, symlink } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders } from "../layout/load.testing"
import { put } from "../writes/writes.testing"
import { realEraseDisk } from "./erase"
import { erase, makeBox, seenIn, watchedDisk } from "./erase.testing"

afterEach(removeTemporaryFolders)

const CHANGED = "changed while it was being deleted"

/** A box with a folder that holds a file, and what a comparison saw of it. */
async function compared() {
  const made = await makeBox()
  await put(made.item, "job/a", "a")
  return { ...made, job: join(made.item, "job"), seen: await seenIn(made.at) }
}

describe("what the comparison did not see", () => {
  const changes = {
    "a file that was put there": [(job: string) => put(job, "late"), "item/job/late"],
    "a folder that was put there": [(job: string) => mkdir(join(job, "late")), "item/job/late"],
    "a link that was put there": [(job: string) => symlink("nowhere", join(job, "late")), "item/job/late"],
    "a file that was written": [(job: string) => put(job, "a", "written since"), "item/job/a"],
    "a file that another one replaced": [
      async (job: string) => {
        await put(job, "new", "a")
        renameSync(join(job, "new"), join(job, "a"))
      },
      "item/job/a",
    ],
    "a link where a file was": [
      async (job: string) => {
        await rm(join(job, "a"))
        await symlink("nowhere", join(job, "a"))
      },
      "item/job/a",
    ],
  } as const

  test.each(Object.entries(changes))("stays as it lies: %s", async (_, [change, path]) => {
    const { at, job, seen } = await compared()
    await change(job)

    expect(await erase(at, { compared: seen })).toEqual({ path, why: CHANGED, untouched: true })
    expect(await readdir(join(at, "item/job"))).toContain(path.split("/").at(-1)!)
    expect(existsSync(join(at, "record.json"))).toBe(true)
  })

  test("is another folder where one was, and another record", async () => {
    const { at, job, seen } = await compared()
    renameSync(job, `${job}-aside`)
    await mkdir(job)
    expect(await erase(at, { compared: seen })).toMatchObject({ why: CHANGED })
    expect(existsSync(job)).toBe(true)

    const other = await compared()
    await put(other.at, "record.json", "other")
    expect(await erase(other.at, { compared: other.seen })).toMatchObject({ path: "record.json", why: CHANGED })
    expect(await readFile(join(other.at, "record.json"), "utf8")).toBe("other")
  })

  test("goes where it is a file that the system leaves", async () => {
    const { at, job, seen } = await compared()
    await put(job, ".DS_Store")
    expect(await erase(at, { compared: seen })).toBeUndefined()
  })

  test("is a folder of the system's name, or a link of it, which are somebody's", async () => {
    const { at, job, seen } = await compared()
    await symlink("nowhere", join(job, ".DS_Store"))
    expect(await erase(at, { compared: seen })).toMatchObject({ path: "item/job/.DS_Store", why: CHANGED })
  })

  test("is put into a folder in the middle of the walk", async () => {
    const { at, job, seen } = await compared()
    await put(job, "b", "b")
    const { disk } = watchedDisk({
      unlink: (name) => {
        realEraseDisk.unlink(name)
        if (name === "a" || name === "b") writeFileSync("precious", "kept")
      },
    })
    const found = await erase(at, { disk, compared: await seenIn(at) })
    expect(found).toEqual({ path: "item/job/precious", why: CHANGED, untouched: false })
    expect(await readFile(join(job, "precious"), "utf8")).toBe("kept")
    expect(seen.has("item/job/precious")).toBe(false)
  })

  test("is written before its turn", async () => {
    const { at, job } = await compared()
    await put(job, "b", "b")
    await put(job, "c", "c")
    let first: string | undefined
    const { disk } = watchedDisk({
      unlink: (name) => {
        realEraseDisk.unlink(name)
        if (first !== undefined) return
        first = name
        for (const other of ["a", "b", "c"]) if (other !== name) writeFileSync(other, "written since")
      },
    })
    expect(await erase(at, { disk })).toMatchObject({ why: CHANGED, untouched: false })
    const left = await readdir(job)
    expect(left.sort()).toEqual(["a", "b", "c"].filter((name) => name !== first))
    expect(await readFile(join(job, left[0]!), "utf8")).toBe("written since")
  })

  test("is an empty folder at the name of the one that was just emptied", async () => {
    const { at, job } = await compared()
    const { disk } = watchedDisk({
      chdir: (path) => {
        realEraseDisk.chdir(path)
        if (path !== ".." || !existsSync(job) || existsSync(join(job, "a"))) return
        rmSync(job, { recursive: true })
        mkdirSync(join(at, "unused"))
        mkdirSync(job)
      },
    })
    expect(await erase(at, { disk })).toMatchObject({ path: "item/job", why: CHANGED })
    expect(existsSync(job)).toBe(true)
  })

  test("is a link to outside at the name of a folder", async () => {
    const { at, job, outside, seen } = await compared()
    rmSync(job, { recursive: true })
    symlinkSync(outside, job)
    expect(await erase(at, { compared: seen })).toMatchObject({ path: "item/job", why: CHANGED })
    expect((await readdir(outside)).sort()).toEqual(["deep", "kept.txt"])
  })
})

test("a folder that was not compared keeps its mode", async () => {
  const { at, job, seen } = await compared()
  renameSync(job, `${job}-aside`)
  await mkdir(job)
  await chmod(job, 0o500)

  expect(await erase(at, { compared: seen })).toMatchObject({ why: CHANGED })
  expect((await lstat(job)).mode & 0o777).toBe(0o500)
  await chmod(job, 0o700)
})
