import { afterEach, describe, expect, test } from "bun:test"
import { lutimes, symlink, utimes, writeFile } from "node:fs/promises"
import { createServer } from "node:net"
import { join } from "node:path"
import { makeFolders, removeTemporaryFolders, temporaryFolder } from "../layout/load.testing"
import { measure, READ_LIMITS, walkBudget, type Met } from "./walk"

afterEach(removeTemporaryFolders)

const read = (path: string, onMet?: (met: Met) => void) => measure(path, walkBudget(READ_LIMITS), { onMet })

/** Sets the times of what is at each path, in seconds; a folder's after what it holds was made. */
async function setTimes(root: string, times: Record<string, number>): Promise<void> {
  for (const [path, time] of Object.entries(times)) await utimes(join(root, path), time, time)
}

/** A file of so many bytes. */
const file = (root: string, path: string, bytes: number) => writeFile(join(root, path), "x".repeat(bytes))

describe("measure on a tree", () => {
  test("counts what is no folder, and takes its times from the files alone", async () => {
    const root = await temporaryFolder()
    await makeFolders(root, "a/b", "empty")
    await file(root, "one", 1)
    await file(root, "a/two", 20)
    await file(root, "a/b/three", 300)
    await setTimes(root, { one: 2000, "a/two": 3000, "a/b/three": 4000, "a/b": 9000, a: 100, empty: 50, ".": 8000 })
    expect(await read(root)).toEqual({
      kind: "folder",
      bytes: 321,
      files: 3,
      newest: 4_000_000,
      oldest: 2_000_000,
      linksCut: { total: 0, items: [] },
      gitTies: { total: 0, items: [] },
      instructions: { total: 0, items: [] },
      unread: { total: 0, items: [] },
      ended: false,
    })
  })

  test("tells of every entry, a folder after what it holds, with its level and totals", async () => {
    const root = await temporaryFolder()
    await makeFolders(root, "b/inner", "a")
    await file(root, "z", 1)
    await file(root, "c", 2)
    await file(root, "b/y", 3)
    await file(root, "b/inner/x", 4)
    await setTimes(root, { z: 10, c: 20, "b/y": 30, "b/inner/x": 40, "b/inner": 50, b: 60, a: 70, ".": 80 })
    const met: Met[] = []
    await read(root, (entry) => met.push(entry))
    const fileAt = (path: string, level: number, bytes: number, time: number) =>
      ({ path, level, kind: "file", bytes, files: 1, newest: time * 1000, oldest: time * 1000 }) as const
    expect(met).toEqual([
      fileAt("c", 1, 2, 20),
      fileAt("z", 1, 1, 10),
      { path: "a", level: 1, kind: "folder", bytes: 0, files: 0, newest: 70_000, oldest: 70_000 },
      fileAt("b/y", 2, 3, 30),
      fileAt("b/inner/x", 3, 4, 40),
      { path: "b/inner", level: 2, kind: "folder", bytes: 4, files: 1, newest: 40_000, oldest: 40_000 },
      { path: "b", level: 1, kind: "folder", bytes: 7, files: 2, newest: 40_000, oldest: 30_000 },
    ])
  })

  test("passes over what the system leaves, also a new one in an old folder", async () => {
    const root = await temporaryFolder()
    await makeFolders(root, "old")
    await file(root, "old/kept", 5)
    for (const name of [".DS_Store", ".localized", "THUMBS.DB", "Desktop.ini"]) await file(root, `old/${name}`, 100)
    await setTimes(root, { "old/kept": 1000, old: 1000, ".": 1000 })
    const met: string[] = []
    const measured = await read(root, ({ path }) => met.push(path))
    expect(measured).toMatchObject({ bytes: 5, files: 1, newest: 1_000_000, oldest: 1_000_000 })
    expect(met).toEqual(["old/kept", "old"])
  })

  test("counts what lies in a folder of such a name", async () => {
    const root = await temporaryFolder()
    await makeFolders(root, "Thumbs.db")
    await file(root, "Thumbs.db/kept", 5)
    const met: string[] = []
    expect(await read(root, ({ path }) => met.push(path))).toMatchObject({ bytes: 5, files: 1 })
    expect(met).toEqual(["Thumbs.db/kept", "Thumbs.db"])
  })

  test("counts a link of such a name like any other", async () => {
    const root = await temporaryFolder()
    await symlink("../elsewhere", join(root, ".DS_Store"))
    const met: string[] = []
    expect(await read(root, ({ path }) => met.push(path))).toMatchObject({
      files: 1,
      linksCut: { total: 1, items: [".DS_Store"] },
    })
    expect(met).toEqual([".DS_Store"])
  })

  test("measures such a name like any other where it is the item", async () => {
    const root = await temporaryFolder()
    await file(root, ".DS_Store", 7)
    expect(await read(join(root, ".DS_Store"))).toMatchObject({ kind: "file", bytes: 7, files: 1 })
  })

  test("takes the times of the folders, its own included, where there is no file", async () => {
    const root = await temporaryFolder()
    await setTimes(root, { ".": 500 })
    expect(await read(root)).toMatchObject({ files: 0, bytes: 0, newest: 500_000, oldest: 500_000 })
    await makeFolders(root, "a/b", "c")
    await setTimes(root, { "a/b": 900, a: 100, c: 300, ".": 500 })
    expect(await read(root)).toMatchObject({ files: 0, newest: 900_000, oldest: 100_000 })
  })
})

describe("measure on an item that is no folder", () => {
  test("counts a file as itself", async () => {
    const root = await temporaryFolder()
    await file(root, "notes", 12)
    await setTimes(root, { notes: 1000 })
    const met: Met[] = []
    expect(await read(join(root, "notes"), (entry) => met.push(entry))).toMatchObject({
      kind: "file",
      bytes: 12,
      files: 1,
      newest: 1_000_000,
      oldest: 1_000_000,
    })
    expect(met).toEqual([])
  })

  test("measures a link to a folder as a link, also with a slash after it", async () => {
    const root = await temporaryFolder()
    await makeFolders(root, "target")
    await file(root, "target/inside", 100)
    await symlink("target", join(root, "link"))
    await lutimes(join(root, "link"), 2000, 2000)
    const measured = {
      kind: "link",
      bytes: "target".length,
      files: 1,
      newest: 2_000_000,
      linksCut: { total: 1, items: ["."] },
    }
    expect(await read(join(root, "link"))).toMatchObject(measured)
    expect(await read(`${join(root, "link")}/`)).toMatchObject(measured)
  })

  test("counts what is neither a file, a folder nor a link", async () => {
    const root = await temporaryFolder()
    const server = createServer()
    await new Promise<void>((listening) => server.listen(join(root, "s"), listening))
    try {
      expect(await read(join(root, "s"))).toMatchObject({ kind: "other", files: 1 })
      expect(await read(root)).toMatchObject({ kind: "folder", files: 1 })
    } finally {
      server.close()
    }
  })

  test("gives nothing where nothing is", async () => {
    const root = await temporaryFolder()
    await file(root, "file", 1)
    expect(await read(join(root, "missing"))).toBeUndefined()
    expect(await read(join(root, "file", "below"))).toBeUndefined()
  })
})
