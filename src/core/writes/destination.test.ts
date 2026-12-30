import { afterEach, describe, expect, spyOn, test } from "bun:test"
import { existsSync } from "node:fs"
import { mkdir, rename } from "node:fs/promises"
import { join } from "node:path"
import { refusal } from "../layout/desk.testing"
import { makeFolders, removeTemporaryFolders, temporaryFolder, withMode } from "../layout/load.testing"
import { realDisk, type Disk } from "../moves/disk"
import { destinationOverlaps, makeWay, requireRoom, unmakeWay, type Destination, type Room } from "./destination"
import { put } from "./writes.testing"

afterEach(removeTemporaryFolders)

/** A disk on which one path lies on another volume, as a mount would have it. */
const mountedAt = (mounted: string): Disk => ({
  ...realDisk,
  lstat: async (path) => {
    const stats = await realDisk.lstat(path)
    if (path === mounted) stats.dev += 1n
    return stats
  },
})

/** A folder to be moved out of `from` into `to`, with a box beside it. */
async function room(): Promise<Room> {
  const root = await temporaryFolder()
  await makeFolders(root, "from/item", "to", "box")
  await put(root, "from/item/a")
  return { at: join(root, "from/item"), path: "to/item", into: join(root, "to"), also: [join(root, "box")] }
}

describe("the room of a move", () => {
  test("is there where all lies on one volume", async () => {
    await expect(requireRoom(await room())).resolves.toBeUndefined()
  })

  test.each([
    ["the item itself", (found: Room) => found.at],
    ["the folder it goes to", (found: Room) => found.into],
    ["a further folder", (found: Room) => found.also[0]!],
  ])("is not there where another volume holds %s", async (_, of) => {
    const found = await room()
    const error = await refusal(requireRoom(found, mountedAt(of(found))))
    expect([error.code, error.details]).toEqual(["invalid_argument", { reason: "other_volume" }])
  })
})

/** Items of a call, each named by its number, with the place each is to have. */
const moving = (...items: [id: string, path: string][]) =>
  items.map(([id, path], index) => ({ source: `${index}`, given: `item ${index}`, found: { id }, path }))

describe("the items of one call", () => {
  test("are compared by place as a volume that folds case compares them", () => {
    const items = moving(["a", "drafts/Job"], ["b", "drafts/job/a"], ["c", "drafts/jobs"])
    expect([...destinationOverlaps(items).keys()]).toEqual([items[1]!])
  })

  test("are not one file under two names", () => {
    const items = moving(["1:2", "drafts/a"], ["1:2", "drafts/b"])
    expect([...destinationOverlaps(items)].map(([item, { message }]) => [item.path, message])).toEqual([
      ["drafts/b", '"item 0" and "item 1" are one file under two names. Move one of them in a call of its own.'],
    ])
  })
})

/** A desk with the folder `home`, and the destination these names lead to below it. */
async function destinationBelow(...names: string[]) {
  const root = await temporaryFolder()
  await makeFolders(root, "home")
  const destination: Destination = {
    path: ["home", ...names].join("/"),
    base: join(root, "home"),
    names,
    repositoriesAllowed: 0,
    isRepository: async () => false,
  }
  return { root, destination }
}

const there = (root: string, ...paths: string[]) => paths.map((path) => existsSync(join(root, path)))

describe("the way to a destination", () => {
  const refusedOnWay = async (destination: Destination) => {
    const { code, details } = await refusal(makeWay(destination))
    return [code, details]
  }

  // The system lets root enter what nobody else may.
  test.skipIf(process.getuid?.() === 0)("is unreadable through a folder that may not be entered", async () => {
    const { root, destination } = await destinationBelow("a", "b", "item")
    await makeFolders(root, "home/a/b")
    await withMode(join(root, "home/a"), 0o600, async () => {
      expect(await refusedOnWay(destination)).toEqual(["forbidden", { reason: "unreadable" }])
    })
  })

  test("is out of reach through a name that is too long for the volume", async () => {
    const { destination } = await destinationBelow("x".repeat(300), "item")
    expect(await refusedOnWay(destination)).toEqual(["forbidden", { reason: "out_of_reach" }])
  })

  test("leaves to somebody else a folder that they make right before it would be made", async () => {
    const { root, destination } = await destinationBelow("theirs", "mine", "item")
    const { mkdir: make } = realDisk
    const spy = spyOn(realDisk, "mkdir").mockImplementation(async (at, mode) => {
      if (at === join(root, "home/theirs")) await make(at)
      await make(at, mode)
    })
    try {
      const made = await makeWay(destination)
      expect(made.map(({ path }) => path)).toEqual(["home/theirs/mine"])
      await unmakeWay(made)
      expect(there(root, "home/theirs", "home/theirs/mine")).toEqual([true, false])
    } finally {
      spy.mockRestore()
    }
  })
})

describe("the folders that a move made", () => {
  async function made() {
    const { root, destination } = await destinationBelow("a", "b", "item")
    return { root, destination, folders: await makeWay(destination) }
  }

  test("go again, the innermost first", async () => {
    const { root, folders } = await made()
    expect(folders.map(({ path }) => path)).toEqual(["home/a", "home/a/b"])
    await unmakeWay(folders)
    expect(there(root, "home/a", "home")).toEqual([false, true])
  })

  test("leave one of somebody else at the name of one that was made", async () => {
    const { root, folders } = await made()
    await rename(join(root, "home/a/b"), join(root, "mine"))
    await mkdir(join(root, "home/a/b"))
    await unmakeWay(folders)
    expect(there(root, "home/a/b", "mine")).toEqual([true, true])
  })

  test("leave one that lies in somebody else's folder by now", async () => {
    const { root, folders } = await made()
    await rename(join(root, "home/a"), join(root, "mine"))
    await makeFolders(root, "home/a/b")
    await unmakeWay(folders)
    expect(there(root, "home/a/b", "mine/b")).toEqual([true, true])
  })
})
