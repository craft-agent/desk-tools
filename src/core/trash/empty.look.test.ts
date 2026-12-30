import { afterEach, describe, expect, test } from "bun:test"
import { rmSync } from "node:fs"
import { dirname, join } from "node:path"
import { isAbortError } from "../errors"
import { removeTemporaryFolders } from "../layout/load.testing"
import { realDisk, type Disk } from "../moves/disk"
import { find, letGoFiles } from "./empty.testing"

afterEach(removeTemporaryFolders)

describe("a box that goes away while its trash is read", () => {
  /** A disk on which `go` happens at one moment of the reading of the box at `at`. */
  const moments: [string, (at: string, go: () => void) => Partial<Disk>][] = [
    [
      "once the trash has been listed",
      (at, go) => ({
        readdir: async (path) => {
          const names = await realDisk.readdir(path)
          if (path === dirname(at)) go()
          return names
        },
      }),
    ],
    [
      "before its record is read",
      (at, go) => ({
        open: (path, flags) => {
          if (path === join(at, "record.json")) go()
          return realDisk.open(path, flags)
        },
      }),
    ],
    [
      "before what it holds is listed",
      (at, go) => ({
        readdir: (path) => {
          if (path === at) go()
          return realDisk.readdir(path)
        },
      }),
    ],
  ]

  test.each(moments)("is nothing that is told of, where it goes %s", async (_, moment) => {
    const { root, file, entries } = await letGoFiles("a.txt", "b.txt")
    const [first, second] = [...entries].sort()
    const at = join(root, first!)
    const go = () => rmSync(at, { recursive: true, force: true })
    const doomed = await find(file, {}, {}, { disk: { ...realDisk, ...moment(at, go) } })
    expect(doomed).toMatchObject({ unknown: [], unread: [] })
    expect(doomed.homes[0]!.boxes.map(({ entry }) => entry)).toEqual([second!])
  })
})

describe("a look into a box that fails", () => {
  test("leaves that box unknown, and the next one is shown", async () => {
    const { root, file, entries } = await letGoFiles("a.txt", "b.txt")
    const [first, second] = [...entries].sort()
    const disk: Disk = {
      ...realDisk,
      readdir: async (path) => {
        if (path === join(root, first!, "item")) throw Object.assign(new Error(path), { code: "EIO" })
        return realDisk.readdir(path)
      },
    }
    const { homes, unknown } = await find(file, {}, {}, { disk })
    expect(unknown).toEqual([first!])
    expect(homes[0]!.boxes.map(({ entry }) => entry)).toEqual([second!])
  })

  test("ends the reading where it is an interrupt", async () => {
    const { file } = await letGoFiles("a.txt")
    const controller = new AbortController()
    const disk: Disk = {
      ...realDisk,
      open: (path, flags) => {
        controller.abort()
        return realDisk.open(path, flags)
      },
    }
    expect(await find(file, {}, {}, { disk, signal: controller.signal }).catch(isAbortError)).toBe(true)
  })
})
