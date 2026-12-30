import { afterEach, describe, expect, test } from "bun:test"
import { truncate } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders } from "../layout/load.testing"
import { DRAFTS, HALF, namesIn, put, refused, sparseFile, writesDesk } from "./writes.testing"

afterEach(removeTemporaryFolders)

const takesSparse = (await sparseFile().finally(removeTemporaryFolders)) !== undefined

describe.skipIf(!takesSparse)("bytes past what a number says exactly", () => {
  async function deskWith(...paths: string[]) {
    const desk = await writesDesk()
    for (const path of paths) {
      await put(desk.root, path, "")
      await truncate(join(desk.root, path), HALF)
    }
    return desk
  }

  test("in one item refuse it before anything moves", async () => {
    const { root, file } = await deskWith(`${DRAFTS}/big/a`, `${DRAFTS}/big/b`)
    expect(await refused(file, [`${DRAFTS}/big`])).toMatchObject({
      code: "invalid_argument",
      message: `"${DRAFTS}/big" holds more bytes than can be said exactly. Move it with your own tools.`,
      details: { reason: "too_large" },
    })
    expect(await namesIn(root, "Projects/Acme")).toEqual(["drafts"])
  })

  test("in all items together refuse the call", async () => {
    const paths = [`${DRAFTS}/a`, `${DRAFTS}/b`]
    const { root, file } = await deskWith(...paths)
    expect(await refused(file, paths)).toMatchObject({
      code: "invalid_argument",
      message: "The items hold more bytes together than can be said exactly. Move fewer in one call.",
      details: { reason: "too_large" },
    })
    expect(await namesIn(root, DRAFTS)).toEqual(["a", "b"])
  })
})
