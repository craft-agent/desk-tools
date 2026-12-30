import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, rename, symlink, truncate, utimes, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders, withMode } from "../layout/load.testing"
import { realDisk, type Disk } from "../moves/disk"
import { add, DRAFTS, HIDDEN, namesIn, put } from "../writes/writes.testing"
import { emptyTrash } from "./empty"
import { ACME_TRASH, find, findAndEmpty, inTrash, leftoverDesk, letGoFiles } from "./empty.testing"
import { realEraseDisk } from "./erase"
import { box, recordOf } from "./read.testing"

afterEach(removeTemporaryFolders)

const EMPTYING = `${ACME_TRASH}/.emptying-0123456789ab`

/** The one box that is found in Acme's trash. */
const shownOf = async (file: string) => (await find(file)).homes[0]!.boxes[0]!

describe("what is found", () => {
  test("is shown by home with what lies there, and nothing is changed by it", async () => {
    const { root, file, entries } = await letGoFiles("a.txt")
    await put(root, "inbox/x.pdf", "scan")
    await add(file, ["inbox/x.pdf"])
    const { homes, unknown, unlisted, closed } = await find(file)
    expect(homes.map(({ home, boxes }) => [home.path, boxes.map(({ from }) => from)])).toEqual([
      ["inbox", ["inbox/x.pdf"]],
      ["Projects/Acme", [`${DRAFTS}/a.txt`]],
    ])
    const marks = { replaced: false, interrupted: false, changed: false }
    expect(homes[1]!.boxes[0]).toMatchObject({ entry: entries[0], bytes: 5, files: 1, state: "item", ...marks })
    expect([unknown, unlisted, closed]).toEqual([[], [], ["Projects"]])
    expect(await inTrash(root)).toHaveLength(1)
  })

  test("keeps those let go long enough, an interrupted one among them", async () => {
    const { root, file } = await letGoFiles("new.txt")
    const old = await box(root, "Projects/Acme", 1, recordOf("drafts/old.txt", {}, 30))
    const begun = await box(root, "Projects/Acme", 2, recordOf("drafts/begun.txt", {}, 30))
    await rename(join(root, begun), join(root, EMPTYING))
    const { homes } = await find(file, { olderThan: 30 })
    expect(homes[0]!.boxes.map(({ entry, interrupted }) => [entry, interrupted])).toEqual([
      [EMPTYING, true],
      [old, false],
    ])
    expect((await find(file, { olderThan: 31 })).homes).toEqual([])
  })

  test("names what nobody can tell what it is, and takes none of it, whatever its name", async () => {
    const { root, file } = await letGoFiles("a.txt")
    const unreadable = await box(root, "Projects/Acme", 1, "not json")
    await put(root, `${ACME_TRASH}/by-hand/precious`)
    await put(root, `${ACME_TRASH}/note.txt`)
    await mkdir(join(root, ACME_TRASH, ".emptying-ffffffffffff"))
    await put(root, `${ACME_TRASH}/.emptying-eeeeeeeeeeee/precious`)
    const strange = await box(root, "Projects/Acme", 2, recordOf("drafts/s.txt"))
    await rename(join(root, strange), join(root, EMPTYING))
    await put(root, `${EMPTYING}/precious`)
    await symlink(join(root, "Projects/Ledger"), join(root, `${ACME_TRASH}/link`))
    const named = [
      ".emptying-0123456789ab",
      ".emptying-eeeeeeeeeeee",
      ".emptying-ffffffffffff",
      unreadable.split("/").at(-1)!,
      "by-hand",
      "link",
      "note.txt",
    ]
    expect((await find(file)).unknown.sort()).toEqual(named.map((name) => `${ACME_TRASH}/${name}`).sort())

    expect((await findAndEmpty(file)).items).toBe(1)
    expect(await inTrash(root)).toEqual(named.sort())
  })

  // Until the engine takes a companion to be a regular file alone, a folder of that name is hidden from it.
  test("takes a box with a folder of a companion's name beside its item for unknown, and it stays", async () => {
    const { root, file, entries } = await letGoFiles("a.txt")
    await put(root, `${entries[0]}/._item/precious`)
    expect(await find(file)).toMatchObject({ homes: [], unknown: entries })
    await findAndEmpty(file)
    expect(await namesIn(root, `${entries[0]}/._item`)).toEqual(["precious"])
  })

  test("leaves a restricted project out until the person's clearance opens it", async () => {
    const { root, file } = await letGoFiles()
    await box(root, `Projects/${HIDDEN}`, 1, recordOf("drafts/a.txt"))
    expect(await find(file)).toMatchObject({ homes: [], closed: ["Projects"] })
    const opened = await find(file, {}, { clearance: "restricted" })
    expect(opened.homes.map(({ home }) => home.path)).toEqual([`Projects/${HIDDEN}`])
    expect(opened.closed).toEqual([])
  })
})

describe("a trash that is not gone into", () => {
  test("a link", async () => {
    const { root, file } = await letGoFiles("a.txt")
    await rename(join(root, ACME_TRASH), join(root, "elsewhere"))
    await symlink(join(root, "elsewhere"), join(root, ACME_TRASH))
    const doomed = await find(file)
    expect(doomed).toMatchObject({ homes: [], unlisted: [ACME_TRASH] })
    await emptyTrash(doomed)
    expect(await namesIn(root, "elsewhere")).toHaveLength(2)
  })

  // The system lets root list what nobody else may.
  test.skipIf(process.getuid?.() === 0)("one that its owner may not list, beside one that is shown", async () => {
    const { root, file } = await letGoFiles("a.txt")
    await put(root, "inbox/x.pdf")
    await add(file, ["inbox/x.pdf"])
    await withMode(join(root, ACME_TRASH), 0o300, async () => {
      const { homes, unlisted } = await find(file)
      expect(unlisted).toEqual([ACME_TRASH])
      expect(homes.map(({ home }) => home.path)).toEqual(["inbox"])
    })
  })

  test("one on another volume than its home", async () => {
    const { root, file } = await letGoFiles("a.txt")
    const disk: Disk = {
      ...realDisk,
      lstat: async (path) => {
        const stats = await realDisk.lstat(path)
        if (path === join(root, ACME_TRASH)) stats.dev += 1n
        return stats
      },
    }
    expect(await find(file, {}, {}, { disk })).toMatchObject({ homes: [], unlisted: [ACME_TRASH] })
  })

  test("one that the system names as a mount point", async () => {
    const { root, file } = await letGoFiles("a.txt")
    const eraseDisk = { ...realEraseDisk, mountPoints: () => new Set([join(root, ACME_TRASH)]) }
    expect(await find(file, {}, {}, { eraseDisk })).toMatchObject({ homes: [], unlisted: [ACME_TRASH] })
  })
})

describe("what is measured", () => {
  test("is what lies there now, and marked where something was written since", async () => {
    const { root, file, entries } = await letGoFiles("a.txt")
    await writeFile(join(root, entries[0]!, "item/a.txt"), "written on and on")
    expect(await shownOf(file)).toMatchObject({ bytes: 17, files: 1, changed: true })
  })

  test("is marked for a file written deep in a folder, and for one that only got newer", async () => {
    const { root, file } = await letGoFiles()
    await put(root, `${DRAFTS}/job/a/b/c.txt`, "c")
    const { discarded } = await add(file, [`${DRAFTS}/job`])
    const deep = join(root, discarded[0].entry, "item/job/a/b/c.txt")
    expect(await shownOf(file)).toMatchObject({ bytes: 1, files: 1, changed: false })
    const later = Date.now() / 1000 + 60
    await utimes(deep, later, later)
    expect(await shownOf(file)).toMatchObject({ bytes: 1, changed: true })
    await truncate(deep, 500)
    expect(await shownOf(file)).toMatchObject({ bytes: 500, changed: true })
  })

  test("is not marked for a leftover", async () => {
    const { file, other } = await leftoverDesk()
    await writeFile(other, "written on under its other name")
    expect(await shownOf(file)).toMatchObject({ state: "leftover", changed: false, bytes: 31 })
  })

  test("is what is left of an interrupted box, with where its item lay", async () => {
    const { root, file } = await letGoFiles()
    await put(root, `${DRAFTS}/job/gone`, "gone")
    await put(root, `${DRAFTS}/job/left`, "left!")
    const { discarded } = await add(file, [`${DRAFTS}/job`])
    await rename(join(root, discarded[0].entry), join(root, EMPTYING))
    await rename(join(root, EMPTYING, "item/job/gone"), join(root, "away"))
    expect(await shownOf(file)).toMatchObject({
      from: `${DRAFTS}/job`,
      entry: EMPTYING,
      bytes: 5,
      files: 1,
      interrupted: true,
      changed: false,
    })
  })
})
