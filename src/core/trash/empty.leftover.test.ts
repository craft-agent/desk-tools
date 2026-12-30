import { afterEach, describe, expect, test } from "bun:test"
import { existsSync, rmSync } from "node:fs"
import { link, readdir, readFile, rm } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders } from "../layout/load.testing"
import { emptyTrash } from "./empty"
import { ACME_TRASH, afterClaim, find, findAndEmpty, inTrash, leftoverDesk, letGoFiles, linkIn } from "./empty.testing"
import { box, emptyBox, recordOf } from "./read.testing"

afterEach(removeTemporaryFolders)

const ONLY_NAME = expect.stringMatching(/^returned-[a-z0-9]{6}\/moved\.txt: is the only name of its file by now$/)

/** The text of the file in the one box of Acme's trash. */
async function inBox(root: string): Promise<string> {
  const at = join(root, ACME_TRASH, (await inTrash(root))[0]!)
  const folder = (await readdir(at)).find((name) => name.startsWith("returned-"))!
  return readFile(join(at, folder, "moved.txt"), "utf8")
}

describe("a leftover", () => {
  test("goes, counts with no size, and the file stays", async () => {
    const { file, other } = await leftoverDesk()
    expect((await find(file)).homes[0]!.boxes.map(({ state }) => state)).toEqual(["leftover"])
    expect(await findAndEmpty(file)).toMatchObject({ items: 1, bytes: 0, stayed: [] })
    expect(await readFile(other, "utf8")).toBe("kept")
  })

  test("stays where it has become the only name of its file while the question was open", async () => {
    const { root, file, other } = await leftoverDesk()
    const done = await findAndEmpty(file, () => rm(other))
    expect(done.stayed.map(({ why }) => why)).toEqual([ONLY_NAME])
    expect(await inBox(root)).toBe("kept")
  })

  test("stays where the other name goes after the claim", async () => {
    const { root, file, other } = await leftoverDesk()
    const shown = await inTrash(root)
    const done = await findAndEmpty(file, undefined, { disk: afterClaim(() => rmSync(other)) })
    expect(done.stayed.map(({ why }) => why)).toEqual([ONLY_NAME])
    expect(await inTrash(root)).toEqual(shown)
    expect(await inBox(root)).toBe("kept")
  })

  test("keeps one of two names where two runs empty the two trashes that hold them", async () => {
    const { root, file } = await letGoFiles()
    const record = recordOf("drafts/a", { reason: "given_up", bytes: 1 })
    const acme = await box(root, "Projects/Acme", 1, record)
    const ledger = await box(root, "Projects/Ledger", 1, record, { item: false })
    await link(join(root, acme, "item/a"), join(root, ledger, "item/a"))
    const runs = await Promise.all(["Acme", "Ledger"].map((project) => find(file, { project })))
    expect(runs.map(({ homes }) => homes[0]!.boxes[0]!.state)).toEqual(["leftover", "leftover"])

    // Both have claimed their box before either walks it.
    let claimed = 0
    let release: () => void
    const both = new Promise<void>((resolve) => (release = resolve))
    const disk = afterClaim(async () => {
      if ((claimed += 1) === 2) release()
      await both
    })
    const done = await Promise.all(runs.map((doomed) => emptyTrash(doomed, { disk })))
    expect(done.map(({ items }) => items).sort()).toEqual([0, 1])
    expect([acme, ledger].filter((entry) => existsSync(join(root, entry, "item/a")))).toHaveLength(1)
  })

  test("goes together with the box that holds its file, whatever their order", async () => {
    const { root, file, entries } = await letGoFiles("a.txt")
    const other = await box(root, "Projects/Acme", 1, recordOf("drafts/a.txt", { reason: "given_up" }), {
      item: false,
    })
    await linkIn(root, `${entries[0]}/item/a.txt`, `${other}/item/a.txt`)
    expect((await find(file)).homes[0]!.boxes.map(({ state }) => state).sort()).toEqual(["item", "leftover"])
    expect(await findAndEmpty(file)).toMatchObject({ items: 2, stayed: [] })
    expect(await inTrash(root)).toEqual([])
  })

  test("and an empty record count with no size", async () => {
    const { root, file } = await leftoverDesk()
    await emptyBox(root, "Projects/Acme", "drafts/gone.txt")
    expect(await findAndEmpty(file)).toMatchObject({ items: 2, bytes: 0, stayed: [] })
    expect(await inTrash(root)).toEqual([])
  })
})
