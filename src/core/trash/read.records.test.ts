import { afterEach, describe, expect, spyOn, test } from "bun:test"
import type { Dirent } from "node:fs"
import { mkdir, rename, rm, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import * as places from "../items/places"
import { makeFolders, removeTemporaryFolders, withMode } from "../layout/load.testing"
import * as names from "../layout/names"
import * as boxes from "../moves/box"
import { ACME, box, boxName, draftsDesk, fromsOf, list, recordOf } from "./read.testing"

afterEach(removeTemporaryFolders)

const unlessRoot = test.skipIf(process.getuid?.() === 0)

const good = recordOf("drafts/x")

describe("desk_trash_read on a record that cannot be trusted", () => {
  test.each([
    ["is no JSON", "{"],
    ["is of another version", { ...good, version: 2 }],
    ["leads out from the home", recordOf("../x")],
    ["leads out on the way", recordOf("drafts/../../x")],
    ["is absolute", recordOf("/etc/x")],
    ["has an empty part", recordOf("drafts//x")],
    ["has a dot part", recordOf("./x")],
    ["has a NUL", recordOf("drafts/x\0")],
    ["gives no time", recordOf("drafts/x", { discarded: "yesterday" })],
    ["names another kind than what lies there", recordOf("drafts/x", { kind: "folder" })],
    ["has a number that is none", recordOf("drafts/x", { bytes: -1 })],
  ])("names the box as unread where its record %s", async (_what, record) => {
    const { root, file } = await draftsDesk()
    const path = await box(root, "", 1, record)
    expect(await list(file)).toMatchObject({ entries: [], unread: [path], unread_total: 1 })
  })

  test("names what is no box, but not the .gitignore, a lock or what the system leaves", async () => {
    const { root, file } = await draftsDesk()
    await box(root, "", 1, good)
    await makeFolders(root, ".trash/other")
    const aside = [".gitignore", ".DS_Store", `._${boxName(1)}`, ".lock", ".lock.0a"]
    for (const name of ["loose", ".locked", boxName(2), ...aside]) {
      await writeFile(join(root, ".trash", name), "x")
    }
    await symlink(boxName(1), join(root, ".trash", boxName(3)))
    await makeFolders(root, `.trash/._${boxName(2)}`)
    const result = await list(file)
    const named = [boxName(2), boxName(3), ".locked", "loose", "other", `._${boxName(2)}`]
    expect([...result.unread].sort()).toEqual(named.map((name) => `.trash/${name}`).sort())
    expect(result.unread_total).toBe(6)
    expect(result.entries).toHaveLength(1)
  })

  // More than a call takes as arguments, given in place of a folder that no test can fill: sorted, so that it stays fast.
  test("counts what is no box, however much lies in a trash", async () => {
    const { file } = await draftsDesk()
    const count = 1_000_000
    const strays = Array.from({ length: count }, (_, nth) => {
      const name = `loose-${String(nth).padStart(7, "0")}`
      return { name, isDirectory: () => false, isFile: () => true } as Dirent
    })
    const readEntries = spyOn(places, "readEntries").mockImplementation(async (at) =>
      at.endsWith(join(ACME, ".trash")) ? strays : [],
    )
    const compare = spyOn(names, "compareNames").mockImplementation((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    try {
      expect((await list(file, { project: "Acme" })).unread_total).toBe(count)
    } finally {
      readEntries.mockRestore()
      compare.mockRestore()
    }
  })

  test("names a box that holds what no move leaves, and one without a record", async () => {
    const { root, file } = await draftsDesk()
    const strange = await box(root, "", 1, good)
    await writeFile(join(root, strange, "more"), "x")
    const bare = await box(root, "", 2, good)
    await rm(join(root, bare, "record.json"))
    expect(await list(file)).toMatchObject({ entries: [], unread: [strange, bare] })
  })

  unlessRoot("names a box in which the item cannot be looked at", async () => {
    const { root, file } = await draftsDesk()
    const closed = await box(root, "", 1, good)
    await withMode(join(root, closed, "item"), 0o000, async () => {
      expect(await list(file)).toMatchObject({ entries: [], unread: [closed] })
    })
  })

  test("tells nothing of a box that another call takes away after the trash was listed", async () => {
    const { root, file } = await draftsDesk()
    const taken = await box(root, "", 1, good)
    const kept = await box(root, "", 2, good)
    const { readRecord } = boxes
    const read = spyOn(boxes, "readRecord").mockImplementation(async (...given) => {
      await rm(join(root, taken), { recursive: true, force: true })
      return readRecord(...given)
    })
    try {
      const result = await list(file)
      expect([result.entries.map(({ entry }: any) => entry), result.unread]).toEqual([[kept], []])
    } finally {
      read.mockRestore()
    }
  })

  test("names a box that holds something else than its record says", async () => {
    const { root, file } = await draftsDesk()
    const other = await box(root, "", 1, good)
    await rename(join(root, other, "item/x"), join(root, other, "item/important"))
    expect(await list(file)).toMatchObject({ entries: [], unread: [other] })
  })

  test("goes into no link: a trash, an inbox or what lies under item", async () => {
    const { root, file } = await draftsDesk(["elsewhere"])
    await box(root, "elsewhere", 1, good)
    await symlink("../../elsewhere/.trash", join(root, ACME, ".trash"))
    await symlink("elsewhere", join(root, "inbox"))
    const linked = await box(root, "", 2, good, { item: false })
    await rm(join(root, linked, "item"), { recursive: true })
    await symlink(join(root, "elsewhere"), join(root, linked, "item"))
    const result = await list(file)
    expect(result).toMatchObject({ entries: [], unread_total: 3 })
    expect(result.unread).toEqual([linked, "inbox/.trash", `${ACME}/.trash`])
  })

  unlessRoot("names a trash, a box and an area that cannot be listed", async () => {
    const { root, file } = await draftsDesk()
    const shut = await box(root, "", 1, good)
    await mkdir(join(root, ACME, ".trash"))
    await withMode(join(root, ACME, ".trash"), 0o000, async () => {
      await withMode(join(root, shut), 0o000, async () => {
        await withMode(join(root, "Home"), 0o000, async () => {
          const result = await list(file)
          expect(result.unread).toEqual([shut, "Home", `${ACME}/.trash`])
          expect(result.unread_total).toBe(3)
          expect(fromsOf(result)).toEqual([])
        })
      })
    })
  })
})
