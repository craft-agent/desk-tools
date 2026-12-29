import { afterEach, describe, expect, test } from "bun:test"
import { mkdirSync, renameSync, writeFileSync } from "node:fs"
import { symlink, writeFile } from "node:fs/promises"
import { basename, join } from "node:path"
import { makeFolders, removeTemporaryFolders, temporaryFolder } from "../layout/load.testing"
import { climbsOut, leadsInto } from "./move-breaks"
import { measure, READ_LIMITS, walkBudget } from "./walk"

afterEach(removeTemporaryFolders)

const read = (path: string, spellings?: string[]) => measure(path, walkBudget(READ_LIMITS), { spellings })

async function links(folder: string, targets: Record<string, string>): Promise<void> {
  for (const [path, target] of Object.entries(targets)) await symlink(target, join(folder, path))
}

describe("climbsOut", () => {
  test("says whether a way goes above the item at any point of it", () => {
    for (const [path, depth] of [
      ["..", 0],
      ["../item/x", 0],
      ["a/../..", 0],
      ["../../x", 1],
      ["x", -1],
    ] as const) {
      expect(climbsOut(path, depth)).toBe(true)
    }
    for (const [path, depth] of [
      ["x/..", 0],
      ["./a//b/../c", 0],
      ["..name", 0],
      ["../x", 1],
      ["../../x/../y", 2],
    ] as const) {
      expect(climbsOut(path, depth)).toBe(false)
    }
  })
})

describe("leadsInto", () => {
  const places = new Set(["/desk/item", "/link/item"])

  test("says whether an absolute path passes one of the places", () => {
    for (const path of [
      "/desk/item",
      "/desk/item/a",
      "/link/item/a/b",
      "/desk/x/../item/a",
      "/desk/item/../other",
      "/Desk/ITEM/a",
    ]) {
      expect(leadsInto(path, places)).toBe(true)
    }
    for (const path of ["/", "/desk", "/desk/item-other", "/desk/other/item", "/elsewhere"]) {
      expect(leadsInto(path, places)).toBe(false)
    }
  })
})

describe("measure on links in an item", () => {
  test("names those that a move of the item would break, by their own path alone", async () => {
    const root = await temporaryFolder()
    await makeFolders(root, "item/sub", "item-other")
    await writeFile(join(root, "item-other/large"), "x".repeat(1000))
    const item = join(root, "item")
    const targets: Record<string, string> = {
      "cut-back": `../${basename(item)}/sub`,
      "cut-broken": "../missing",
      "cut-into": join(item, "sub"),
      "cut-into-broken": join(item, "missing"),
      "cut-out": "../item-other",
      "cut-parent": "..",
      "sub/cut-deep": "../../item-other",
      "kept-broken": "missing",
      "kept-inside": "sub",
      "kept-self": ".",
      "kept-up": "sub/..",
      "kept-out-absolute": join(root, "item-other"),
      "sub/kept-dots": "..name",
      "sub/kept-up": "..",
    }
    await links(item, targets)
    const measured = await read(item)
    expect(measured).toMatchObject({ kind: "folder", files: Object.keys(targets).length })
    expect(measured!.bytes).toBe(Object.values(targets).reduce((sum, target) => sum + Buffer.byteLength(target), 0))
    expect(measured!.linksCut).toEqual({
      total: 7,
      items: ["cut-back", "cut-broken", "cut-into", "cut-into-broken", "cut-out", "cut-parent", "sub/cut-deep"],
    })
  })

  test("takes a path by another spelling of the item for one into it", async () => {
    const root = await temporaryFolder()
    await makeFolders(root, "item")
    await symlink(root, join(root, "alias"))
    await links(join(root, "item"), { into: join(root, "alias/item/x"), past: join(root, "alias/other") })
    expect((await read(join(root, "item")))!.linksCut.total).toBe(0)
    expect((await read(join(root, "item"), [join(root, "alias/item/")]))!.linksCut.items).toEqual(["into"])
  })

  test("cuts an item that is a relative link, and not one that is an absolute one", async () => {
    const root = await temporaryFolder()
    await links(root, { relative: "x", up: "../x", absolute: join(root, "x"), self: join(root, "self") })
    for (const name of ["relative", "up"]) {
      expect((await read(join(root, name)))!.linksCut).toEqual({ total: 1, items: ["."] })
    }
    for (const name of ["absolute", "self"]) expect((await read(join(root, name)))!.linksCut.total).toBe(0)
  })

  test("names the first 50 by name of more, and counts them all", async () => {
    const root = await temporaryFolder()
    await makeFolders(root, "a")
    const top = Array.from({ length: 40 }, (_, index) => `z${String(index).padStart(2, "0")}`)
    const below = Array.from({ length: 30 }, (_, index) => `a/${String(index).padStart(2, "0")}`)
    await links(root, Object.fromEntries([...top, ...below].map((path) => [path, "../../elsewhere"])))
    expect((await read(root))!.linksCut).toEqual({ total: 70, items: [...below, ...top.slice(0, 20)] })
  })
})

describe("measure on an item that changes while it is walked", () => {
  async function walkedWhile(change: (item: string) => void) {
    const root = await temporaryFolder()
    await makeFolders(root, "item/later")
    await writeFile(join(root, "item/a"), "x")
    await writeFile(join(root, "item/later/b"), "x")
    const item = join(root, "item")
    let changed = false
    return measure(item, walkBudget(READ_LIMITS), {
      onMet: () => {
        if (!changed) change(item)
        changed = true
      },
    })
  }

  test("gives nothing for one that was renamed", async () => {
    expect(await walkedWhile((item) => renameSync(item, `${item}-moved`))).toBeUndefined()
  })

  test("gives nothing for one that gave way to another folder or to a file", async () => {
    for (const make of [(item: string) => mkdirSync(item), (item: string) => writeFileSync(item, "x")]) {
      expect(
        await walkedWhile((item) => {
          renameSync(item, `${item}-moved`)
          make(item)
        }),
      ).toBeUndefined()
    }
  })

  test("measures one in which only what it holds changed", async () => {
    const measured = await walkedWhile((item) => writeFileSync(join(item, "new"), "x"))
    expect(measured).toMatchObject({ files: 2, ended: false })
  })
})
