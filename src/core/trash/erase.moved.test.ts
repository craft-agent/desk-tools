import { afterEach, describe, expect, test } from "bun:test"
import { existsSync, renameSync, symlinkSync } from "node:fs"
import { chmod, lstat, readdir } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders } from "../layout/load.testing"
import { put } from "../writes/writes.testing"
import { realEraseDisk } from "./erase"
import { erase, makeBox, watchedDisk, wholeOf } from "./erase.testing"

afterEach(removeTemporaryFolders)

const CHANGED = "changed while it was being deleted"

/** A box with a folder of so many files in its item. */
async function folderOf(files: number) {
  const made = await makeBox()
  for (let index = 0; index < files; index += 1) await put(made.item, `job/${index}`)
  return { ...made, job: join(made.item, "job"), moved: join(made.root, "moved") }
}

describe("what another process does meanwhile", () => {
  test("a folder that is moved out of the box while the walk is in it keeps all that is left in it", async () => {
    const { at, job, moved } = await folderOf(20)
    let gone = 0
    const { disk, asked } = watchedDisk()
    const unlink = disk.unlink
    disk.unlink = (name) => {
      unlink(name)
      if ((gone += 1) === 5) renameSync(job, moved)
    }
    expect(await erase(at, { disk })).toMatchObject({ why: CHANGED, untouched: false })
    expect(await readdir(moved)).toHaveLength(15)
    expect(asked).toHaveLength(5)
    expect(existsSync(join(at, "record.json"))).toBe(true)
  })

  test("a link left between two turns where a folder was moved away leads nowhere", async () => {
    const { at, job, moved } = await folderOf(260)
    let scheduled = false
    const { disk, asked } = watchedDisk()
    const unlink = disk.unlink
    disk.unlink = (name) => {
      unlink(name)
      if (scheduled) return
      scheduled = true
      // Runs when the walk lets the process do something else.
      setImmediate(() => {
        renameSync(job, moved)
        symlinkSync(moved, job)
      })
    }
    expect(await erase(at, { disk })).toMatchObject({ why: CHANGED })
    const left = (await readdir(moved)).length
    expect(left).toBeGreaterThan(0)
    expect(left + asked.length).toBe(260)
  })

  test("a folder that is moved away keeps its mode", async () => {
    const { at, item, job, moved } = await folderOf(1)
    await chmod(job, 0o500)
    const { disk, asked } = watchedDisk({
      chdir: (path) => {
        realEraseDisk.chdir(path)
        // Its parent, since a folder that may not be written cannot be given another one.
        if (path === "job") renameSync(item, moved)
      },
    })
    expect(await erase(at, { disk })).toMatchObject({ why: CHANGED, untouched: true })
    expect(asked).toEqual([])
    expect((await lstat(join(moved, "job"))).mode & 0o777).toBe(0o500)
    await chmod(join(moved, "job"), 0o700)
  })

  test("a folder that cannot be told where it lies ends the walk", async () => {
    const { at } = await folderOf(2)
    const { disk, asked } = watchedDisk({
      lstat: (path) => {
        if (path === "../..") throw Object.assign(new Error(), { code: "EACCES" })
        return realEraseDisk.lstat(path)
      },
    })
    expect(await erase(at, { disk })).toMatchObject({ why: CHANGED })
    expect(asked).toEqual([])
  })

  test("a folder that is swapped for a link to outside after the look takes nothing there along", async () => {
    const { at, item, outside } = await makeBox()
    await put(item, "job/swapped/kept.txt", "in the box")
    const before = await wholeOf(outside)
    const { disk, asked } = watchedDisk({
      chdir: (path) => {
        if (path === "swapped") {
          renameSync("swapped", "aside")
          symlinkSync(outside, "swapped")
        }
        realEraseDisk.chdir(path)
      },
    })
    expect(await erase(at, { disk })).toEqual({ path: "item/job/swapped", why: CHANGED, untouched: true })
    expect(await wholeOf(outside)).toEqual(before)
    expect(asked).toEqual([])
  })
})
