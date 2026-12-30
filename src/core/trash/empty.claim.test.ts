import { afterEach, describe, expect, spyOn, test } from "bun:test"
import { existsSync, renameSync, writeFileSync } from "node:fs"
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises"
import { basename, join } from "node:path"
import * as items from "../items/walk"
import { removeTemporaryFolders } from "../layout/load.testing"
import { realDisk, type Disk } from "../moves/disk"
import { add, DRAFTS, namesIn, put, recordIn } from "../writes/writes.testing"
import { ACME_TRASH, afterClaim, failingAt, find, findAndEmpty, inTrash, letGoFiles } from "./empty.testing"
import { realEraseDisk } from "./erase"
import { recordOf } from "./read.testing"

afterEach(removeTemporaryFolders)

const CHANGED = "changed since it was shown"

const nameOf = (entry: string) => entry.split("/").at(-1)!

/** A draft folder with two files that was let go. */
async function folderLetGo() {
  const desk = await letGoFiles()
  await put(desk.root, `${DRAFTS}/job/a/b/c.txt`, "c")
  await put(desk.root, `${DRAFTS}/job/d.txt`, "d")
  const { discarded } = await add(desk.file, [`${DRAFTS}/job`])
  return { ...desk, entry: discarded[0].entry as string }
}

describe("what is deleted", () => {
  test("is what was shown, with the trash and its .gitignore staying", async () => {
    const { root, file } = await letGoFiles("a.txt", "b.txt")
    await mkdir(join(root, DRAFTS, "job/sub"), { recursive: true })
    await add(file, [`${DRAFTS}/job`])
    const done = await findAndEmpty(file)
    expect(done).toEqual({ items: 3, bytes: 10, stayed: [], notBegun: 0, interrupted: false })
    expect(await namesIn(root, ACME_TRASH)).toEqual([".gitignore"])
  })

  test("is not what came while the question was open", async () => {
    const { root, file } = await letGoFiles("a.txt")
    const done = await findAndEmpty(file, async () => {
      await put(root, `${DRAFTS}/late.txt`)
      await add(file, [`${DRAFTS}/late.txt`])
    })
    expect(done.items).toBe(1)
    expect(await inTrash(root)).toHaveLength(1)
  })

  const changes = {
    "a file in it was written": (at: string) => writeFile(join(at, "item/job/d.txt"), "other"),
    "a file was put deep into it": (at: string) => writeFile(join(at, "item/job/a/b/precious"), "x"),
    "a file deep in it was taken": (at: string) => rm(join(at, "item/job/a/b/c.txt")),
    "a name came into it": (at: string) => writeFile(join(at, "item/more"), "x"),
    "its record says something else": (at: string) =>
      writeFile(join(at, "record.json"), JSON.stringify(recordOf("drafts/b"))),
  }

  test.each(Object.entries(changes))("leaves a box, under its own name, where %s", async (_, change) => {
    const { root, file, entry } = await folderLetGo()
    const done = await findAndEmpty(file, () => change(join(root, entry)))
    expect(done.items).toBe(0)
    expect(done.stayed).toEqual([{ entry, from: `${DRAFTS}/job`, why: CHANGED }])
    expect(await inTrash(root)).toEqual([nameOf(entry)])
  })

  test("leaves another folder that took a box's name", async () => {
    const { root, file, entry } = await folderLetGo()
    const at = join(root, entry)
    const done = await findAndEmpty(file, async () => {
      await rename(at, `${at}-aside`)
      await mkdir(join(at, "item"), { recursive: true })
      await writeFile(join(at, "record.json"), await readFile(`${at}-aside/record.json`, "utf8"))
    })
    expect(done.stayed.map(({ why }) => why)).toEqual([CHANGED])
    expect(await inTrash(root)).toEqual([nameOf(entry), `${nameOf(entry)}-aside`])
  })

  test("leaves a box into which something comes after the claim, and gives it back its name", async () => {
    const { root, file, entry } = await folderLetGo()
    const disk = afterClaim((_, to) => writeFileSync(join(to, "item/job/a/precious"), "x"))
    const done = await findAndEmpty(file, undefined, { disk })
    expect(done.stayed).toEqual([{ entry, from: `${DRAFTS}/job`, why: CHANGED }])
    expect((await readdir(join(root, entry, "item/job/a"))).sort()).toEqual(["b", "precious"])
  })

  test("gives it another box's name where its own is taken by then, so that it is shown as a box", async () => {
    const { root, file, entry } = await folderLetGo()
    const disk = afterClaim(async (from, to) => {
      writeFileSync(join(to, "item/job/d.txt"), "written meanwhile")
      await mkdir(from)
    })
    const done = await findAndEmpty(file, undefined, { disk })
    const names = await inTrash(root)
    expect(names.filter((name) => name.startsWith(".emptying-"))).toEqual([])
    expect(done.stayed[0]!.entry).not.toBe(entry)
    expect(names).toContain(nameOf(done.stayed[0]!.entry))
    expect((await find(file)).homes[0]!.boxes.map((shown) => shown.entry)).toEqual([done.stayed[0]!.entry])
  })

  test("deletes nothing of a box that another takes away right after the claim", async () => {
    const { root, file } = await letGoFiles("a.txt")
    const disk = afterClaim((_, to) => renameSync(to, `${to}-gone`))
    const done = await findAndEmpty(file, undefined, { disk })
    expect(done).toMatchObject({ items: 0, stayed: [{ why: CHANGED }] })
    const [name] = await inTrash(root)
    expect(await readdir(join(root, ACME_TRASH, name!, "item"))).toEqual(["a.txt"])
  })
})

describe("a box whose deletion fails", () => {
  test("gets its name back where nothing of it is deleted, and the next one goes on", async () => {
    const { root, file, entries } = await letGoFiles("a.txt", "b.txt")
    const done = await findAndEmpty(file, undefined, { eraseDisk: failingAt("a.txt") })
    expect(done.items).toBe(1)
    expect(done.stayed).toEqual([{ entry: entries[0]!, from: `${DRAFTS}/a.txt`, why: "item/a.txt: EPERM" }])
    expect(await inTrash(root)).toEqual([nameOf(entries[0]!)])
    expect(existsSync(join(root, entries[0]!, "item/a.txt"))).toBe(true)
  })

  test("gets its name back where the walk after the claim fails, and the next one goes on", async () => {
    const { root, file, entries } = await letGoFiles("a.txt", "b.txt")
    const [first] = [...entries].sort()
    const { measure } = items
    let failed = false
    const walk = spyOn(items, "measure").mockImplementation(async (...given) => {
      if (failed || !basename(given[0]).startsWith(".emptying-")) return measure(...given)
      failed = true
      throw Object.assign(new Error(given[0]), { code: "EIO" })
    })
    try {
      const done = await findAndEmpty(file)
      expect(done).toMatchObject({ items: 1, stayed: [{ entry: first, why: "EIO" }] })
      expect(await inTrash(root)).toEqual([nameOf(first!)])
    } finally {
      walk.mockRestore()
    }
  })

  test("stays where the claim fails, and the next one goes on", async () => {
    const { root, file, entries } = await letGoFiles("a.txt", "b.txt")
    const [first] = [...entries].sort()
    const disk: Disk = {
      ...realDisk,
      rename: async (from, to) => {
        if (from === join(root, first!)) throw Object.assign(new Error(from), { code: "EACCES" })
        await realDisk.rename(from, to)
      },
    }
    const done = await findAndEmpty(file, undefined, { disk })
    expect(done).toMatchObject({ items: 1, stayed: [{ entry: first, why: "EACCES" }] })
    expect(await inTrash(root)).toEqual([nameOf(first!)])
  })

  test("keeps the new name where something of it is deleted, and is shown as interrupted", async () => {
    const { root, file, entry } = await folderLetGo()
    let gone = 0
    const eraseDisk = {
      ...realEraseDisk,
      unlink: (name: string) => {
        if (gone === 1) throw Object.assign(new Error(name), { code: "EIO" })
        realEraseDisk.unlink(name)
        gone += 1
      },
    }
    const done = await findAndEmpty(file, undefined, { eraseDisk })
    const stayed = done.stayed[0]!
    expect(stayed.entry).toMatch(/^Projects\/Acme\/\.trash\/\.emptying-[0-9a-f]{12}$/)
    expect(stayed.entry).not.toBe(entry)
    expect(await recordIn(root, stayed.entry)).toMatchObject({ from: "drafts/job" })
    expect((await find(file)).homes[0]!.boxes).toMatchObject([{ entry: stayed.entry, interrupted: true, files: 1 }])

    expect(await findAndEmpty(file)).toMatchObject({ items: 1, stayed: [] })
    expect(await inTrash(root)).toEqual([])
  })

  test("leaves an interrupted one under a new name where something was put into it", async () => {
    const { root, file, entry } = await folderLetGo()
    const begun = `${ACME_TRASH}/.emptying-0123456789ab`
    await rename(join(root, entry), join(root, begun))
    const done = await findAndEmpty(file, () => writeFile(join(root, begun, "item/job/a/precious"), "x"))
    expect(done.stayed.map(({ why }) => why)).toEqual([CHANGED])
    const [name] = await inTrash(root)
    expect([name!.startsWith(".emptying-"), name !== nameOf(begun)]).toEqual([true, true])
    expect(existsSync(join(root, ACME_TRASH, name!, "item/job/a/precious"))).toBe(true)
  })
})

describe("an interrupt", () => {
  test("at the claim gives the box its name back and says what was not begun", async () => {
    const { root, file, entries } = await letGoFiles("a.txt", "b.txt")
    const controller = new AbortController()
    const disk: Disk = afterClaim(() => controller.abort())
    const done = await findAndEmpty(file, undefined, { disk, signal: controller.signal })
    expect(done).toMatchObject({ items: 0, notBegun: 1, interrupted: true })
    expect(done.stayed.map(({ why }) => why)).toEqual(["interrupted"])
    expect((await inTrash(root)).sort()).toEqual(entries.map(nameOf).sort())
  })

  test("in the middle of a box leaves it under the new name, for a later run", async () => {
    const { root, file } = await folderLetGo()
    const controller = new AbortController()
    const eraseDisk = {
      ...realEraseDisk,
      unlink: (name: string) => {
        realEraseDisk.unlink(name)
        controller.abort()
      },
    }
    // Enough entries that the walk lets the interrupt be heard before it is done.
    for (let index = 0; index < 250; index += 1) {
      await put(root, `${ACME_TRASH}/${(await inTrash(root))[0]}/item/job/many/${index}`)
    }
    const done = await findAndEmpty(file, undefined, { eraseDisk, signal: controller.signal })
    expect(done).toMatchObject({ items: 0, interrupted: true })
    expect((await inTrash(root))[0]).toStartWith(".emptying-")
    expect(await findAndEmpty(file)).toMatchObject({ items: 1, stayed: [] })
    expect(await realDisk.readdir(join(root, ACME_TRASH))).toEqual([".gitignore"])
  })
})
