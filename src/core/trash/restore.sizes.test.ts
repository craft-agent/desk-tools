import { afterEach, describe, expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { truncate } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders } from "../layout/load.testing"
import { DRAFTS, HALF, namesIn, put, sparseFile, writesDesk } from "../writes/writes.testing"
import { bring, letGo, refusedBack } from "./restore.testing"

afterEach(removeTemporaryFolders)

/** One byte more than a number says exactly, which `node:fs` makes no file of. */
const TOO_LARGE = "9007199254740993"

const resize = (path: string) => spawnSync("truncate", ["-s", TOO_LARGE, path]).status === 0

/** Whether the volume makes files of these sizes, which take no room there, and the program for the second is there. */
async function makesSparseFiles(): Promise<{ half: boolean; huge: boolean }> {
  const file = await sparseFile()
  return { half: file !== undefined, huge: file !== undefined && resize(file) }
}

const takes = await makesSparseFiles().finally(removeTemporaryFolders)

describe("sizes that no number can say", () => {
  test.skipIf(!takes.half)("of all items together refuse the call, and nothing moves", async () => {
    const { root, file } = await writesDesk()
    const paths = [`${DRAFTS}/a`, `${DRAFTS}/b`]
    for (const path of paths) await put(root, path, "")
    const items = await letGo(file, paths)
    for (const [index, { entry }] of items.entries()) {
      await truncate(join(root, entry, "item", index === 0 ? "a" : "b"), HALF)
    }
    expect(await refusedBack(file, items)).toMatchObject({
      message: "The items hold more bytes together than can be said exactly. Move fewer in one call.",
      details: { reason: "too_large" },
    })
    expect(await namesIn(root, DRAFTS)).toEqual([])
  })

  test.skipIf(!takes.huge)("of a file that gives way refuse it before it goes into a trash", async () => {
    const { root, file } = await writesDesk()
    await put(root, `${DRAFTS}/a`)
    const [item] = await letGo(file, [`${DRAFTS}/a`])
    await put(root, `${DRAFTS}/a`, "")
    expect(resize(join(root, `${DRAFTS}/a`))).toBe(true)
    await expect(bring(file, [{ ...item!, replace: true }])).rejects.toMatchObject({
      message: `"${DRAFTS}/a" holds more bytes than can be said exactly. Move it with your own tools.`,
      details: { reason: "too_large" },
    })
    expect(await namesIn(root, "Projects/Acme/.trash")).toHaveLength(2)
  })
})
