import { afterEach, describe, expect, test } from "bun:test"
import { chmod, link, lstat, readFile, rm, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders } from "../layout/load.testing"
import { realDisk } from "../moves/disk"
import { faulty, itemAt, trashOf } from "../moves/moves.testing"
import { restore } from "../moves/move"
import { add, DRAFTS, namesIn, put, recordIn, writesDesk } from "../writes/writes.testing"
import { bring, letGo, refusedBack } from "./restore.testing"

afterEach(removeTemporaryFolders)

const NOTE = `${DRAFTS}/note.md`

/** A file that was let go, with another one at its place by now. */
async function superseded() {
  const desk = await writesDesk()
  await put(desk.root, NOTE, "first")
  const [item] = await letGo(desk.file, [NOTE])
  await put(desk.root, NOTE, "second")
  return { ...desk, item: item! }
}

const textAt = (root: string, path: string) => readFile(join(root, path), "utf8")

describe("a name that a file has taken", () => {
  test("is refused, and nothing moves", async () => {
    const { root, file, item } = await superseded()
    const error = await refusedBack(file, [item])
    expect([error.code, error.details, error.message]).toEqual([
      "invalid_argument",
      { reason: "taken" },
      `"${NOTE}" is taken by a file. With replace: true that one goes into the trash.`,
    ])
    expect(await textAt(root, NOTE)).toBe("second")
    expect(await textAt(root, `${item.entry}/item/note.md`)).toBe("first")
  })

  test("is had with replace, and a second restore with replace puts that file back", async () => {
    const { root, file, item } = await superseded()
    const { restored } = await bring(file, [{ ...item, replace: true }])
    const { replaced } = restored[0]
    expect(await textAt(root, NOTE)).toBe("first")
    expect(await textAt(root, `${replaced}/item/note.md`)).toBe("second")
    expect(await recordIn(root, replaced)).toMatchObject({
      from: "drafts/note.md",
      kind: "file",
      bytes: 6,
      files: 1,
      reason: "replaced",
    })

    const again = await bring(file, [{ entry: replaced, to: NOTE, replace: true }])
    expect(await textAt(root, NOTE)).toBe("second")
    expect(await textAt(root, `${again.restored[0].replaced}/item/note.md`)).toBe("first")
  })

  test("says replace where nothing is there, and replaces nothing", async () => {
    const { root, file, item } = await superseded()
    await rm(join(root, NOTE))
    const { restored } = await bring(file, [{ ...item, replace: true }])
    expect(restored[0].replaced).toBeUndefined()
    expect(await textAt(root, NOTE)).toBe("first")
  })

  test("is not had by a folder, a link or for a folder, whatever the item says", async () => {
    const { root, file, item } = await superseded()
    await rm(join(root, NOTE))
    await put(root, `${NOTE}/inside`)
    await put(root, `${DRAFTS}/job/a.txt`)
    const [job] = await letGo(file, [`${DRAFTS}/job`])
    await put(root, `${DRAFTS}/job`, "a file")
    await put(root, `${DRAFTS}/to-link`, "x")
    const [plain] = await letGo(file, [`${DRAFTS}/to-link`])
    await symlink("nowhere", join(root, `${DRAFTS}/to-link`))

    for (const one of [item, job!, plain!]) {
      const error = await refusedBack(file, [{ ...one, replace: true }])
      expect([error.details, error.message]).toEqual([
        { reason: "taken" },
        `"${one.to}" is taken. Move what is there first.`,
      ])
    }
    expect(await textAt(root, `${DRAFTS}/job`)).toBe("a file")
  })

  test("stays as it is where it changes while the person is asked", async () => {
    const { root, file, item } = await superseded()
    const confirm = async () => {
      await writeFile(join(root, NOTE), "edited meanwhile")
      return true
    }
    await expect(bring(file, [{ ...item, replace: true }], {}, { confirm })).rejects.toMatchObject({ code: "stale" })
    expect(await textAt(root, NOTE)).toBe("edited meanwhile")
    expect(await textAt(root, `${item.entry}/item/note.md`)).toBe("first")
  })

  test("is not replaced where a file appears only after the check", async () => {
    const { root, file, item } = await superseded()
    await rm(join(root, NOTE))
    const confirm = async () => {
      await writeFile(join(root, NOTE), "appeared")
      return true
    }
    await expect(bring(file, [{ ...item, replace: true }], {}, { confirm })).rejects.toMatchObject({
      code: "invalid_argument",
      details: { reason: "taken" },
    })
    expect(await textAt(root, NOTE)).toBe("appeared")
  })
})

describe("an interrupted restore", () => {
  /** The engine's restore, stopped after the new name was made and before the one in the box was given up. */
  async function interrupted() {
    const desk = await writesDesk()
    await put(desk.root, NOTE, "kept")
    const [item] = await letGo(desk.file, [NOTE])
    const box = { trash: trashOf(desk.root, "Projects/Acme"), at: join(desk.root, item!.entry) }
    const { disk } = faulty(({ op }) => op === "rename")
    const held = await itemAt(join(box.at, "item/note.md"))
    await expect(restore(disk, { box, item: held }, join(desk.root, NOTE))).rejects.toThrow()
    expect((await lstat(join(desk.root, NOTE))).nlink).toBe(2)
    return { ...desk, item: item! }
  }

  test.each([{}, { replace: true as const }])("is finished by a second call %o", async (extra) => {
    const { root, file, item } = await interrupted()
    const { restored } = await bring(file, [{ ...item, ...extra }])
    expect(restored[0].replaced).toBeUndefined()
    expect((await lstat(join(root, NOTE))).nlink).toBe(1)
    expect(await textAt(root, NOTE)).toBe("kept")
    expect(await namesIn(root, "Projects/Acme/.trash")).toEqual([".gitignore"])
  })

  test("of a link is finished where the same link lies at the place", async () => {
    const { root, file } = await writesDesk()
    const path = `${DRAFTS}/link`
    await put(root, `${DRAFTS}/keep`)
    await symlink("keep", join(root, path))
    const [item] = await letGo(file, [path])
    await symlink("keep", join(root, path))

    await bring(file, [item!])
    expect(await namesIn(root, "Projects/Acme/.trash")).toEqual([".gitignore"])
  })

  test("is finished where the second name is all that was made", async () => {
    const { root, file } = await writesDesk()
    await put(root, NOTE, "kept")
    const [item] = await letGo(file, [NOTE])
    await link(join(root, item!.entry, "item/note.md"), join(root, NOTE))

    await bring(file, [item!])
    expect((await lstat(join(root, NOTE))).nlink).toBe(1)
  })
})

describe("the folders that a call made", () => {
  test("go again where the item does not arrive", async () => {
    const { root, file } = await writesDesk()
    await put(root, `${DRAFTS}/job/sub/a.txt`, "a")
    const [item] = await letGo(file, [`${DRAFTS}/job/sub/a.txt`])
    await rm(join(root, `${DRAFTS}/job`), { recursive: true })
    const slot = join(root, item!.entry, "item")
    // The name in the box cannot be given up, so the engine takes its new name back.
    const confirm = async () => {
      await chmod(slot, 0o500)
      return true
    }
    try {
      await expect(bring(file, [item!], {}, { confirm })).rejects.toMatchObject({ code: "forbidden" })
    } finally {
      await chmod(slot, 0o700)
    }
    expect(await namesIn(root, DRAFTS)).toEqual([])
    expect(await namesIn(root, `${item!.entry}/item`)).toEqual(["a.txt"])
  })

  test("are not made through a link that appears after the check", async () => {
    const { root, file } = await writesDesk()
    await put(root, `${DRAFTS}/job/a.txt`, "a")
    const [item] = await letGo(file, [`${DRAFTS}/job/a.txt`])
    await rm(join(root, `${DRAFTS}/job`), { recursive: true })
    const confirm = async () => {
      await symlink(join(root, "Projects/Ledger"), join(root, `${DRAFTS}/job`))
      return true
    }
    await expect(bring(file, [item!], {}, { confirm })).rejects.toMatchObject({
      code: "forbidden",
      details: { reason: "out_of_reach" },
    })
    expect(await namesIn(root, "Projects/Ledger")).toEqual([])
  })

  test("leave the other items to go on where one fails", async () => {
    const { root, file } = await writesDesk()
    await put(root, `${DRAFTS}/a.txt`, "a")
    await put(root, `${DRAFTS}/b.txt`, "b")
    const items = await letGo(file, [`${DRAFTS}/a.txt`, `${DRAFTS}/b.txt`])
    const confirm = async () => {
      await writeFile(join(root, `${DRAFTS}/a.txt`), "appeared")
      return true
    }
    const result = await bring(file, items, {}, { confirm })
    expect(result.restored.map(({ path }: any) => path)).toEqual([`${DRAFTS}/b.txt`])
    expect(result.totals.items).toBe(1)
    expect(Object.keys(result.errors)).toEqual([`${DRAFTS}/a.txt`])
    expect(result.errors[`${DRAFTS}/a.txt`]).toStartWith("invalid_argument: ")
    expect(await textAt(root, `${DRAFTS}/a.txt`)).toBe("appeared")
  })
})

test("a discard's files and those replaced by it can all be brought back", async () => {
  const { root, file } = await writesDesk()
  await put(root, NOTE, "one")
  const { discarded } = await add(file, [NOTE])
  await put(root, NOTE, "two")
  const { restored } = await bring(file, [{ entry: discarded[0].entry, to: NOTE, replace: true }])
  expect(await realDisk.readdir(join(root, restored[0].replaced, "item"))).toEqual(["note.md"])
})
