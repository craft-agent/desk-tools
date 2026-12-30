import { afterEach, describe, expect, test } from "bun:test"
import { truncate } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders } from "../layout/load.testing"
import { DRAFTS, HALF, makesSparseFiles, namesIn, put, resize, writesDesk } from "../writes/writes.testing"
import { bring, letGo, refusedBack } from "./restore.testing"

afterEach(removeTemporaryFolders)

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
