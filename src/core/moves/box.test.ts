import { afterAll, describe, expect, test } from "bun:test"
import { lstat, mkdir, readdir, readFile, rmdir, symlink, writeFile } from "node:fs/promises"
import { basename, join } from "node:path"
import { dropBox, isLockName, itemIn, newBox, readRecord, readyTrash, type NewRecord } from "./box"
import { realDisk } from "./disk"
import { ITEM, makeDesk, PLACE, removeDesks, systemError, trashOf, watched } from "./moves.testing"

afterAll(removeDesks)

const RECORD: NewRecord = { from: ITEM, kind: "file", bytes: 3, files: 1, reason: "discarded" }

async function place() {
  const root = await makeDesk()
  return trashOf(root, PLACE)
}

async function box() {
  const trash = await place()
  await readyTrash(realDisk, trash)
  return newBox(realDisk, trash, RECORD)
}

describe("a trash", () => {
  test("is made with a .gitignore that ignores everything, for its owner alone where it is closed", async () => {
    const trash = { ...(await place()), closed: true }
    await readyTrash(realDisk, trash)
    expect(await readFile(join(trash.at, ".gitignore"), "utf8")).toBe("*\n")
    expect((await lstat(trash.at)).mode & 0o777).toBe(0o700)
  })

  test("that is there gets the .gitignore it lacks, and keeps one it has", async () => {
    const trash = await place()
    await mkdir(trash.at)
    await readyTrash(realDisk, trash)
    expect(await readFile(join(trash.at, ".gitignore"), "utf8")).toBe("*\n")
    await writeFile(join(trash.at, ".gitignore"), "kept\n")
    await readyTrash(realDisk, trash)
    expect(await readFile(join(trash.at, ".gitignore"), "utf8")).toBe("kept\n")
  })

  test("tells the files by which calls take turns from somebody's of a like name", () => {
    const locks = [".lock", ".lock.", `.lock.${"0a".repeat(16)}`]
    expect([...locks, ".locked", ".lock-x", ".lock.txt", "lock"].filter(isLockName)).toEqual(locks)
  })

  test("is never made together with the folder it lies in", async () => {
    const trash = await place()
    const deep = { ...trash, at: join(trash.at, "below") }
    await expect(readyTrash(realDisk, deep)).rejects.toMatchObject({ code: "ENOENT" })
  })
})

describe("a box", () => {
  test("is named for the moment, and holds its record and an empty folder", async () => {
    const { at } = await box()
    expect(at.split("/").at(-1)).toMatch(/^\d{8}T\d{6}-[a-z0-9]{6}$/)
    expect((await readdir(at)).sort()).toEqual(["item", "record.json"])
    const { discarded, ...record } = JSON.parse(await readFile(join(at, "record.json"), "utf8"))
    expect(record).toEqual({ version: 1, ...RECORD })
    expect(discarded).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}[+-]\d\d:\d\d$/)
  })

  test("takes another name where one is taken", async () => {
    const trash = await place()
    await readyTrash(realDisk, trash)
    let taken = 2
    const disk = watched(({ op }) => {
      if (op === "mkdir" && taken-- > 0) throw systemError("EEXIST", "taken")
    })
    const { at } = await newBox(disk, trash, RECORD)
    expect((await readdir(trash.at)).sort()).toEqual([".gitignore", at.split("/").at(-1)!])
  })

  test("leaves nothing in the trash where the folder for the item cannot be made", async () => {
    const trash = await place()
    await readyTrash(realDisk, trash)
    const disk = watched(({ op, path }) => {
      if (op === "mkdir" && basename(path) === "item") throw systemError("EIO", "failed")
    })
    await expect(newBox(disk, trash, RECORD)).rejects.toMatchObject({ code: "EIO" })
    expect(await readdir(trash.at)).toEqual([".gitignore"])
  })

  test("is taken away once it is empty", async () => {
    const made = await box()
    await dropBox(realDisk, made)
    expect(await readdir(made.trash.at)).toEqual([".gitignore"])
  })

  test("is taken away also where the system keeps a file of its own beside each entry", async () => {
    const made = await box()
    const disk = watched(() => {})
    disk.readdir = async (path) => [...(await realDisk.readdir(path)), "._item", "._record.json"]
    await dropBox(disk, made)
    expect(await readdir(made.trash.at)).toEqual([".gitignore"])
  })

  test("is taken away where a file is listed beside an entry that it made and that is gone", async () => {
    const made = await box()
    await rmdir(join(made.at, "item"))
    const disk = watched(() => {})
    disk.readdir = async (path) => [...(await realDisk.readdir(path)), "._item", "._second", "._returned-abc123"]
    await dropBox(disk, made)
    expect(await readdir(made.trash.at)).toEqual([".gitignore"])
  })

  test.each([
    { what: "a folder", name: "._item", put: (at: string) => mkdir(at) },
    { what: "a link", name: "._item", put: (at: string) => symlink("nowhere", at) },
    { what: "a folder", name: "._record.json", put: (at: string) => mkdir(at) },
    { what: "a folder", name: "item/._thing", put: (at: string) => mkdir(at) },
    { what: "a link", name: "item/._thing", put: (at: string) => symlink("nowhere", at) },
  ])("keeps its record while $what lies at $name, which is no file kept beside an entry", async ({ name, put }) => {
    const made = await box()
    if (name.startsWith("item/")) await writeFile(itemIn(made, "thing"), "x")
    await put(join(made.at, name))
    await dropBox(realDisk, made)
    expect(await readRecord(realDisk, made)).toMatchObject(RECORD)
    expect((await lstat(join(made.at, name))).isFile()).toBe(false)
  })

  test.each(["item/thing", "second", "put-there", "._gone"])("keeps its record while it holds %s", async (name) => {
    const made = await box()
    await writeFile(join(made.at, name), "x")
    await dropBox(realDisk, made)
    expect(await readRecord(realDisk, made)).toMatchObject(RECORD)
    expect(await readFile(join(made.at, name), "utf8")).toBe("x")
  })

  test("keeps its record where something is put into it as it is taken away", async () => {
    const made = await box()
    const disk = watched(async ({ op }) => {
      if (op === "rmdir" || op === "unlink") await writeFile(itemIn(made, "late"), "x").catch(() => {})
    })
    await dropBox(disk, made)
    expect(await readRecord(realDisk, made)).toMatchObject(RECORD)
  })

  test("keeps its record where a folder comes into it once its own are gone", async () => {
    const made = await box()
    let reads = 0
    const disk = watched(async ({ op }) => {
      if (op === "readdir" && (reads += 1) === 2) await mkdir(join(made.at, "returned-abc123"))
    })
    await dropBox(disk, made)
    expect(await readRecord(realDisk, made)).toMatchObject(RECORD)
  })
})

describe("the record of a box", () => {
  const written = { version: 1, ...RECORD, discarded: "2030-01-02T03:04:05.000+00:00" }

  async function holding(text: string) {
    const made = await box()
    await writeFile(join(made.at, "record.json"), text)
    return made
  }

  test("is read without the keys it does not know", async () => {
    const made = await holding(JSON.stringify({ ...written, more: true }))
    expect(await readRecord(realDisk, made)).toEqual(written as never)
  })

  test.each([
    ["no JSON", "{"],
    ["another version", JSON.stringify({ ...written, version: 2 })],
    ["a kind that there is not", JSON.stringify({ ...written, kind: "socket" })],
    ["a missing key", JSON.stringify({ ...written, from: undefined })],
    ["more than 64 KiB", JSON.stringify({ ...written, from: "a".repeat(64 * 1024) })],
  ])("of %s cannot be read", async (_, text) => {
    expect(await readRecord(realDisk, await holding(text))).toBeUndefined()
  })

  test("is not read through a link, and is missing without a word", async () => {
    const made = await box()
    await writeFile(join(made.trash.at, "outside.json"), JSON.stringify(written))
    await realDisk.unlink(join(made.at, "record.json"))
    expect(await readRecord(realDisk, made)).toBeUndefined()
    await symlink("../outside.json", join(made.at, "record.json"))
    expect(await readRecord(realDisk, made)).toBeUndefined()
  })
})
