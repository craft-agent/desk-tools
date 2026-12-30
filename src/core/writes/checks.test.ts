import { afterEach, describe, expect, test } from "bun:test"
import { link, symlink } from "node:fs/promises"
import { join } from "node:path"
import { foldsCase, makeFolders, removeTemporaryFolders, withMode } from "../layout/load.testing"
import { add, DRAFTS, namesIn, put, reasonsOf, refused, writesDesk } from "./writes.testing"

afterEach(removeTemporaryFolders)

const unlessRoot = test.skipIf(process.getuid?.() === 0)

async function deskWithJob() {
  const desk = await writesDesk()
  await put(desk.root, `${DRAFTS}/job/a.txt`, "first")
  await put(desk.root, `${DRAFTS}/job/b.txt`, "second")
  return desk
}

describe("items of one call that touch each other", () => {
  test("one given twice", async () => {
    const { file } = await deskWithJob()
    const path = `${DRAFTS}/job/a.txt`
    expect(await refused(file, [path, path])).toMatchObject({
      code: "invalid_argument",
      message: `"${path}" and "${path}" are one item. Give it once.`,
      details: { reason: "overlap" },
    })
  })

  test("one spelling of another, where the volume folds case", async () => {
    const { root, file } = await deskWithJob()
    if (!(await foldsCase(root))) return
    const paths = [`${DRAFTS}/job/a.txt`, `${DRAFTS}/JOB/A.TXT`]
    expect((await refused(file, paths)).message).toBe(`"${paths[0]}" and "${paths[1]}" are one item. Give it once.`)
  })

  test("one file under two names", async () => {
    const { root, file } = await deskWithJob()
    await link(join(root, `${DRAFTS}/job/a.txt`), join(root, `${DRAFTS}/twin.txt`))
    const paths = [`${DRAFTS}/job/a.txt`, `${DRAFTS}/twin.txt`]
    expect(await refused(file, paths)).toMatchObject({
      message: `"${paths[0]}" and "${paths[1]}" are one file under two names. Move one of them in a call of its own.`,
      details: { reason: "overlap" },
    })
  })

  test("one inside another, whichever comes first", async () => {
    const { file } = await deskWithJob()
    const [inner, outer] = [`${DRAFTS}/job/a.txt`, `${DRAFTS}/job`]
    for (const paths of [
      [inner, outer],
      [outer, inner],
    ]) {
      expect((await refused(file, paths)).message).toBe(`"${inner}" lies in "${outer}". Give one of them.`)
    }
  })

  test("all of them at once, and nothing is moved", async () => {
    const { root, file } = await deskWithJob()
    const paths = [`${DRAFTS}/job`, `${DRAFTS}/job/a.txt`, `${DRAFTS}/job/b.txt`]
    expect(await reasonsOf(file, paths)).toEqual({ [paths[1]!]: "overlap", [paths[2]!]: "overlap" })
    expect(await namesIn(root, `${DRAFTS}/job`)).toEqual(["a.txt", "b.txt"])
  })
})

describe("what a move cannot change", () => {
  test("a trash that is a link or a file", async () => {
    const { root, file } = await deskWithJob()
    await makeFolders(root, "elsewhere")
    await symlink("../../elsewhere", join(root, "Projects/Acme/.trash"))
    await put(root, "inbox/a.pdf")
    await put(root, "inbox/.trash")
    const paths = [`${DRAFTS}/job/a.txt`, "inbox/a.pdf"]
    expect(await reasonsOf(file, paths)).toEqual({ [paths[0]!]: "out_of_reach", [paths[1]!]: "out_of_reach" })
    expect((await refused(file, [paths[0]!])).message).toBe(
      'The trash "Projects/Acme/.trash" is no folder of its own. Move what lies there away, then try again.',
    )
  })

  unlessRoot("a folder that may not be written, be it the item's, its own or the trash", async () => {
    const { root, file } = await deskWithJob()
    await makeFolders(root, `${DRAFTS}/other/sub`, "Projects/Ledger/drafts", "Projects/Ledger/.trash")
    await put(root, "Projects/Ledger/drafts/note.md")
    const paths = [`${DRAFTS}/job/a.txt`, `${DRAFTS}/other`, "Projects/Ledger/drafts/note.md"]
    await withMode(join(root, `${DRAFTS}/job`), 0o500, async () => {
      await withMode(join(root, `${DRAFTS}/other`), 0o500, async () => {
        await withMode(join(root, "Projects/Ledger/.trash"), 0o500, async () => {
          expect(await reasonsOf(file, paths)).toEqual(Object.fromEntries(paths.map((path) => [path, "not_writable"])))
          await expect(add(file, [paths[0]!])).rejects.toMatchObject({ code: "forbidden" })
        })
      })
    })
  })

  unlessRoot("a home that may not be written, where the trash is still to be made", async () => {
    const { root, file } = await deskWithJob()
    await withMode(join(root, "Projects/Acme"), 0o500, async () => {
      expect(await refused(file, [`${DRAFTS}/job/a.txt`])).toMatchObject({ details: { reason: "not_writable" } })
    })
  })
})
