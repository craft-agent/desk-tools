import { afterEach, describe, expect, test } from "bun:test"
import { appendFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { chmod, mkdir, readFile, rm } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders } from "../layout/load.testing"
import { realDisk, type Disk } from "../moves/disk"
import { add, DRAFTS, HIDDEN, put } from "../writes/writes.testing"
import { ACME_TRASH, find, findAndEmpty, inTrash, letGoFiles } from "./empty.testing"
import { realEraseDisk } from "./erase"
import { box, boxName, recordOf } from "./read.testing"

afterEach(removeTemporaryFolders)

/** A disk on which `after` happens once a folder has been listed. */
const listing = (folder: string, after: () => void): Disk => ({
  ...realDisk,
  readdir: async (path) => {
    const names = await realDisk.readdir(path)
    if (path === folder) after()
    return names
  },
})

/** A box as a discard leaves it before the item comes, with where the item's file will lie. */
async function filling() {
  const desk = await letGoFiles()
  const entry = await box(desk.root, "Projects/Acme", 1, recordOf("drafts/a"), { item: false })
  const item = join(desk.root, entry, "item")
  return { ...desk, entry, item, file: join(item, "a"), layout: desk.file }
}

test("a box that holds something else than its record says is not known, and stays", async () => {
  const { root, file, entries } = await letGoFiles("old.txt")
  const [item, other] = ["old.txt", "important.txt"].map((name) => join(root, entries[0]!, "item", name))
  renameSync(item!, other!)
  expect(await find(file)).toMatchObject({ homes: [], unknown: entries })
  await findAndEmpty(file)
  expect(await readFile(other!, "utf8")).toBe("old.txt")
})

describe("a box that changes while it is read", () => {
  test("is read again where a call fills it, and shown with what it holds", async () => {
    const { item, file, layout } = await filling()
    let filled = false
    const disk = listing(item, () => {
      if (!filled) writeFileSync(file, "the whole item")
      filled = true
    })
    const { homes, unknown } = await find(layout, {}, {}, { disk })
    expect(homes[0]!.boxes).toMatchObject([{ state: "item", bytes: 14, files: 1 }])
    expect(unknown).toEqual([])
  })

  test("is read again where it gets another record, which says when it was let go", async () => {
    const desk = await letGoFiles()
    const old = recordOf("drafts/a", {}, 40)
    const entry = await box(desk.root, "Projects/Acme", 1, old)
    const at = join(desk.root, entry)
    let written = false
    const disk = listing(join(at, "item"), () => {
      if (!written) writeFileSync(join(at, "record.json"), JSON.stringify(recordOf("drafts/a")))
      written = true
    })
    expect(await find(desk.file, { olderThan: 30 }, {}, { disk })).toMatchObject({ homes: [], unknown: [] })
    expect((await find(desk.file, {}, {}, { disk })).homes[0]!.boxes).toMatchObject([{ entry }])
  })

  test("is read again where the item is taken out of it, and shown as empty", async () => {
    const { root, file, entries } = await letGoFiles("a.txt")
    const item = join(root, entries[0]!, "item/a.txt")
    const disk: Disk = {
      ...realDisk,
      lstat: async (path) => {
        const stats = await realDisk.lstat(path)
        if (path === item) rmSync(item)
        return stats
      },
    }
    const { homes, unknown } = await find(file, {}, {}, { disk })
    expect(homes[0]!.boxes).toMatchObject([{ entry: entries[0], state: "empty", bytes: 0, files: 0 }])
    expect(unknown).toEqual([])
  })

  test("is not known where it keeps changing", async () => {
    const { file, layout, entry } = await filling()
    writeFileSync(file, "x")
    // Written on after every look at it, as a call that is still at it does.
    const disk: Disk = {
      ...realDisk,
      lstat: async (path) => {
        const stats = await realDisk.lstat(path)
        if (path === file) appendFileSync(file, "x")
        return stats
      },
    }
    expect(await find(layout, {}, {}, { disk })).toMatchObject({ homes: [], unknown: [entry] })
  })
})

// The system lets root read what nobody else may.
describe.skipIf(process.getuid?.() === 0)("a box of which not all can be read", () => {
  test.each([0o300, 0o600, 0o000])("is named and stays, with a folder of the mode %i in it", async (mode) => {
    const { root, file } = await letGoFiles("plain.txt")
    await put(root, `${DRAFTS}/job/shut/a`)
    const { discarded } = await add(file, [`${DRAFTS}/job`])
    const entry: string = discarded[0].entry
    const shut = join(root, entry, "item/job/shut")
    await chmod(shut, mode)
    try {
      const doomed = await find(file)
      expect(doomed.unread).toEqual([entry])
      expect(doomed.homes[0]!.boxes.map(({ from }) => from)).toEqual([`${DRAFTS}/plain.txt`])
      expect(await findAndEmpty(file)).toMatchObject({ items: 1, stayed: [] })
      expect(await inTrash(root)).toEqual([entry.split("/").at(-1)!])
    } finally {
      await chmod(shut, 0o700)
    }
    expect(await readFile(join(shut, "a"), "utf8")).toBe("x")
  })

  test("is named where a folder of the box itself cannot be listed", async () => {
    const { root, file, entries } = await letGoFiles("a.txt")
    const item = join(root, entries[0]!, "item")
    await chmod(item, 0o300)
    try {
      expect(await find(file)).toMatchObject({ homes: [], unread: entries, unknown: [] })
    } finally {
      await chmod(item, 0o700)
    }
  })

  test("stays where a folder is closed after it was shown", async () => {
    const { root, file } = await letGoFiles()
    await put(root, `${DRAFTS}/job/open/a`)
    const { discarded } = await add(file, [`${DRAFTS}/job`])
    const open = join(root, discarded[0].entry, "item/job/open")
    const done = await findAndEmpty(file, () => chmod(open, 0o300))
    expect(done).toMatchObject({ items: 0, stayed: [{ why: "changed since it was shown" }] })
    await chmod(open, 0o700)
    expect(await readFile(join(open, "a"), "utf8")).toBe("x")
  })
})

describe("what comes after the comparison", () => {
  /** A disk of the walk that does something right after it first removes a name. */
  const afterFirst = (then: (name: string) => void) => {
    let first = true
    return {
      ...realEraseDisk,
      unlink: (name: string) => {
        realEraseDisk.unlink(name)
        if (first) then(name)
        first = false
      },
    }
  }

  test("stays, with its box under the new name, and the next run shows it", async () => {
    const { root, file } = await letGoFiles()
    await put(root, `${DRAFTS}/job/a`, "a")
    await put(root, `${DRAFTS}/job/b`, "b")
    const { discarded } = await add(file, [`${DRAFTS}/job`])
    const eraseDisk = afterFirst(() => writeFileSync("precious", "kept"))
    const done = await findAndEmpty(file, undefined, { eraseDisk })
    expect(done.items).toBe(0)
    expect(done.stayed[0]!.why).toBe("item/job/precious: changed while it was being deleted")
    expect(done.stayed[0]!.entry).toStartWith(`${ACME_TRASH}/.emptying-`)
    expect(done.stayed[0]!.entry).not.toBe(discarded[0].entry)
    expect(await readFile(join(root, done.stayed[0]!.entry, "item/job/precious"), "utf8")).toBe("kept")
    const [shown] = (await find(file)).homes[0]!.boxes
    // The two that were compared are gone; what came later is all that is left.
    expect(shown).toMatchObject({ entry: done.stayed[0]!.entry, interrupted: true, files: 1, bytes: 4 })
  })

  test("a file that is written before its turn stays", async () => {
    const { root, file } = await letGoFiles()
    for (const name of ["a", "b"]) await put(root, `${DRAFTS}/job/${name}`, name)
    await add(file, [`${DRAFTS}/job`])
    const eraseDisk = afterFirst((name) => writeFileSync(name === "a" ? "b" : "a", "written since"))
    const done = await findAndEmpty(file, undefined, { eraseDisk })
    expect(done.stayed[0]!.why).toMatch(/^item\/job\/[ab]: changed while it was being deleted$/)
  })
})

describe("a project that is exchanged with a restricted one", () => {
  /** A desk with a box in Acme, visible, and one in the closed project, of another name and size. */
  async function twoProjects() {
    const desk = await letGoFiles("visible.txt")
    await box(desk.root, `Projects/${HIDDEN}`, 1, recordOf("drafts/secret-plan.txt", { bytes: 4321 }))
    const at = (name: string) => join(desk.root, "Projects", name)
    const exchange = () => {
      renameSync(at("Acme"), at("aside"))
      renameSync(at(HIDDEN), at("Acme"))
      renameSync(at("aside"), at(HIDDEN))
    }
    return { ...desk, exchange }
  }

  const nothingOfIt = (doomed: object) => {
    const told = JSON.stringify(doomed)
    expect(told).not.toContain("secret-plan")
    expect(told).not.toContain("4321")
    expect(told).not.toContain(boxName(1))
    expect(doomed).toMatchObject({ homes: [], unknown: [], unread: [], unlisted: [ACME_TRASH] })
  }

  test("before its trash is listed", async () => {
    const { file, exchange } = await twoProjects()
    // Asked once, after the homes are chosen and before the first trash is looked at.
    const eraseDisk = {
      ...realEraseDisk,
      mountPoints: () => {
        exchange()
        return new Set<string>()
      },
    }
    nothingOfIt(await find(file, { project: "Acme" }, {}, { eraseDisk }))
  })

  test("while its boxes are read", async () => {
    const { root, file, exchange } = await twoProjects()
    await mkdir(join(root, ACME_TRASH, "by-hand"))
    let exchanged = false
    const disk = listing(join(root, ACME_TRASH), () => {
      if (!exchanged) exchange()
      exchanged = true
    })
    nothingOfIt(await find(file, { project: "Acme" }, {}, { disk }))
  })

  test("with every project listed, and its boxes read", async () => {
    const { root, file, exchange } = await twoProjects()
    let exchanged = false
    const disk: Disk = {
      ...realDisk,
      open: async (path, flags) => {
        if (!exchanged && path.startsWith(join(root, ACME_TRASH))) {
          exchanged = true
          exchange()
        }
        return realDisk.open(path, flags)
      },
    }
    nothingOfIt(await find(file, {}, {}, { disk }))
    await rm(join(root, "Projects/Acme"), { recursive: true, force: true })
  })
})
