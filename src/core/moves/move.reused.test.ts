import { afterAll, describe, expect, test } from "bun:test"
import { rename, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { realDisk, type Disk } from "./disk"
import { failureOf, removeDesks, thingsAt, watched } from "./moves.testing"
import { MOVES, type Trial } from "./trials.testing"

afterAll(removeDesks)

/** What `lstat` says of a file that another could be taken for. */
const NUMBER = ["dev", "ino"] as const
const NUMBER_SIZE_AND_TIME = [...NUMBER, "size", "mtimeNs"] as const

/** A disk that says of what lies at `path` what it said of the item, as of a file that got the item's number. */
async function reusing(disk: Disk, trial: Trial, path: string, keys: readonly (typeof NUMBER_SIZE_AND_TIME)[number][]) {
  const item = await realDisk.lstat(trial.at)
  const lstat = disk.lstat
  disk.lstat = async (looked) => {
    const stats = await lstat(looked)
    return looked === path ? Object.assign(stats, Object.fromEntries(keys.map((key) => [key, item[key]]))) : stats
  }
  return disk
}

async function writeAnew(path: string, text: string): Promise<void> {
  await rm(path, { force: true })
  await writeFile(path, text)
}

describe("a new file that gets the number of the item that was deleted", () => {
  test.each([
    { move: "relocate", alike: "its number", keys: NUMBER },
    { move: "restore", alike: "its number", keys: NUMBER },
    { move: "relocate", alike: "its number, size and time", keys: NUMBER_SIZE_AND_TIME },
    { move: "restore", alike: "its number, size and time", keys: NUMBER_SIZE_AND_TIME },
  ])("with $alike is not taken for the item's further name by a $move", async ({ move, keys }) => {
    const trial = await MOVES[move]!.prepare("full file")
    let done = false
    const disk = watched(async (coming) => {
      if (done || coming.op !== "link") return
      done = true
      // Moved away, not removed, so that the file system cannot give its number to the file at the old name too.
      await rename(trial.at, join(trial.root, "elsewhere/item"))
      await writeFile(trial.at, "saved under the old name")
      await writeAnew(trial.to!, "a stranger's words")
    })
    const run = trial.run(await reusing(disk, trial, trial.to!, keys))
    expect(await failureOf(run)).toMatchObject({ name: "ToolError" })
    expect((await thingsAt(trial.to!))[0]!.content).toBe("a stranger's words")
    expect((await thingsAt(trial.at))[0]!.content).toBe("saved under the old name")
  })

  test.each(["relocate", "restore"])("is not taken for the item once a %s has made the new name", async (move) => {
    const trial = await MOVES[move]!.prepare("full file")
    let linked = false
    const disk = watched(async (coming) => {
      if (coming.op === "link") linked = true
      // Before the old name is given up.
      if (!linked || coming.op !== "rename") return
      await rm(trial.at)
      await writeAnew(trial.to!, "a stranger's words")
    })
    const run = trial.run(await reusing(disk, trial, trial.to!, NUMBER))
    expect(await failureOf(run)).toMatchObject({ code: "stale" })
    expect((await thingsAt(trial.to!))[0]!.content).toBe("a stranger's words")
    expect(await realDisk.lstat(trial.to!)).toMatchObject({ nlink: 1n })
  })
})
