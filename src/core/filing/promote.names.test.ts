import { afterEach, describe, expect, mock, spyOn, test } from "bun:test"
import { mkdir, symlink } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders } from "../layout/load.testing"
import * as findModule from "../projects/find"
import { DRAFTS, namesIn, put, writesDesk } from "../writes/writes.testing"
import { DOCS, keep, reasonsKept, refusedKeep } from "./promote.testing"

afterEach(async () => {
  mock.restore()
  await removeTemporaryFolders()
})

const FROM = `${DRAFTS}/job/a.txt`

/** One byte more than a name holds, in fewer characters than that. */
const TOO_LONG = "é".repeat(128)

async function withDraft() {
  const desk = await writesDesk()
  await put(desk.root, FROM, "a")
  return desk
}

const cannotBeGiven = (to: string) =>
  `"${to}" holds a name that cannot be given: with a space around it, a control character or more than 255 bytes. Choose another.`

describe("a new name that would not read as what it is", () => {
  test.each([
    ["the item's, with a space before it", " a.txt"],
    ["the item's, with a space after it", "a.txt "],
    ["the item's, with a line break", "a\nb"],
    ["the item's, with a bell", "a\u0007"],
    ["the item's, too long", TOO_LONG],
    ["a new folder's, with a space around it", "sub /a.txt"],
    ["a new folder's, with a line break", "sub\n/a.txt"],
    ["a new folder's, too long", `${TOO_LONG}/a.txt`],
    ["that of a folder below a new one", "new/ sub/a.txt"],
    ["that of a long folder below a new one", `new/${"x".repeat(300)}/a.txt`],
  ])("is refused where it is %s", async (_, below) => {
    const { root, file } = await withDraft()
    const to = `${DOCS}/${below}`
    const error = await refusedKeep(file, [{ from: FROM, to }])
    expect([error.code, error.message, error.details]).toEqual(["invalid_argument", cannotBeGiven(to), undefined])
    expect(await namesIn(root, "Projects/Acme")).toEqual(["drafts"])
  })

  test("stays with a folder that is there", async () => {
    const { root, file } = await withDraft()
    await mkdir(join(root, `${DOCS}/ odd /new`), { recursive: true })
    const { promoted } = await keep(file, [{ from: FROM, to: `${DOCS}/ odd /new/a.txt` }])
    expect(promoted[0].path).toBe(`${DOCS}/ odd /new/a.txt`)
  })

  test("is not what a way that is out of reach is told for", async () => {
    const { root, file } = await withDraft()
    await mkdir(join(root, DOCS), { recursive: true })
    await symlink("nowhere", join(root, `${DOCS}/link`))
    expect(await reasonsKept(file, [{ from: FROM, to: `${DOCS}/link/${TOO_LONG}/a.txt` }])).toEqual(["out_of_reach"])
  })
})

describe("one folder that is mounted in two areas", () => {
  test("is two destinations, each with the audience of its area", async () => {
    const { root, file } = await withDraft()
    await put(root, `${DRAFTS}/job/b.txt`)
    // Only a mount gives two paths one folder, which takes rights: the ids are given as a mount would make them.
    const { findProject } = findModule
    spyOn(findModule, "findProject").mockImplementation(async (...args) => ({
      ...(await findProject(...args)),
      id: "1:1",
    }))
    const error = await refusedKeep(file, [
      { from: FROM, to: `${DOCS}/a.txt` },
      { from: `${DRAFTS}/job/b.txt`, to: "Home/Birch/docs/b.txt" },
    ])
    expect(error.details).toEqual({ reason: "several_destinations", destinations: ["Projects/Acme", "Home/Birch"] })
  })
})
