import { afterEach, describe, expect, test } from "bun:test"
import { truncate } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders } from "../layout/load.testing"
import { DRAFTS, HALF, makesSparseFiles, namesIn, put, resize, writesDesk } from "../writes/writes.testing"
import { DOCS, refusedKeep } from "./promote.testing"

afterEach(removeTemporaryFolders)

const takes = await makesSparseFiles().finally(removeTemporaryFolders)

describe("sizes that no number can say", () => {
  test.skipIf(!takes.half)("of all items together refuse the call, and nothing moves", async () => {
    const { root, file } = await writesDesk()
    const names = ["one", "two"]
    for (const name of names) {
      await put(root, `${DRAFTS}/job/${name}`, "")
      await truncate(join(root, `${DRAFTS}/job/${name}`), HALF)
    }
    const items = names.map((name) => ({ from: `${DRAFTS}/job/${name}`, to: `${DOCS}/${name}` }))
    expect(await refusedKeep(file, items)).toMatchObject({
      message: "The items hold more bytes together than can be said exactly. Move fewer in one call.",
      details: { reason: "too_large" },
    })
    expect(await namesIn(root, `${DRAFTS}/job`)).toEqual(names)
  })

  test.skipIf(!takes.huge)("of a file that gives way refuse it before it goes into a trash", async () => {
    const { root, file } = await writesDesk()
    await put(root, `${DRAFTS}/job/a`)
    await put(root, `${DOCS}/a`, "")
    expect(resize(join(root, `${DOCS}/a`))).toBe(true)
    const items = [{ from: `${DRAFTS}/job/a`, to: `${DOCS}/a`, replace: true as const }]
    expect(await refusedKeep(file, items)).toMatchObject({
      message: `"${DOCS}/a" holds more bytes than can be said exactly. Move it with your own tools.`,
      details: { reason: "too_large" },
    })
    expect(await namesIn(root, "Projects/Acme")).toEqual(["docs", "drafts"])
  })
})
