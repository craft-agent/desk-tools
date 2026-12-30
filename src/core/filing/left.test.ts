import { afterEach, describe, expect, test } from "bun:test"
import { rename, rm, symlink } from "node:fs/promises"
import { join } from "node:path"
import { openDesk } from "../layout/desk"
import { INIT_COMMAND, removeTemporaryFolders, withMode } from "../layout/load.testing"
import { movablesAt } from "../writes/reach"
import { put, writesDesk } from "../writes/writes.testing"
import { leftInDrafts } from "./left"

afterEach(removeTemporaryFolders)

const unlessRoot = test.skipIf(process.getuid?.() === 0)

/** A draft that holds three files in folders, with one item of it as a call finds it. */
async function withDraft() {
  const { root, file } = await writesDesk()
  for (const path of ["sub/a.txt", "deep/b.txt", "c.txt"]) await put(root, `drafts/job/${path}`, "ab")
  const desk = await openDesk({ options: { layout_file: file } }, INIT_COMMAND)
  return { root, items: await movablesAt(desk, ["drafts/job/sub/a.txt"]) }
}

const UNKNOWN = [{ draft: "drafts/job", files: 0, bytes: 0, incomplete: true as const }]

describe("what stays in a draft", () => {
  test("is counted once for a draft that several items came from", async () => {
    const { items } = await withDraft()
    expect(await leftInDrafts([...items, ...items])).toEqual([{ draft: "drafts/job", files: 3, bytes: 6 }])
  })

  unlessRoot("is incomplete where a folder of it cannot be read", async () => {
    const { root, items } = await withDraft()
    await withMode(join(root, "drafts/job/deep"), 0o000, async () => {
      const partly = { draft: "drafts/job", files: 2, bytes: 4, incomplete: true as const }
      expect(await leftInDrafts(items)).toEqual([partly])
    })
  })

  test("is incomplete for a call that was cancelled", async () => {
    const { items } = await withDraft()
    expect(await leftInDrafts(items, AbortSignal.abort())).toEqual(UNKNOWN)
  })

  test("is not known where the draft is gone", async () => {
    const { root, items } = await withDraft()
    await rm(join(root, "drafts/job"), { recursive: true })
    expect(await leftInDrafts(items)).toEqual(UNKNOWN)
  })

  test("tells nothing of what a link leads to that took the place of a folder on the way", async () => {
    const { root, items } = await withDraft()
    await rename(join(root, "drafts"), join(root, "aside"))
    await symlink(join(root, "aside"), join(root, "drafts"))
    expect(await leftInDrafts(items)).toEqual(UNKNOWN)
  })
})
