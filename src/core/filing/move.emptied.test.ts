import { afterEach, describe, expect, test } from "bun:test"
import { chmod, mkdir, rename, rm, symlink } from "node:fs/promises"
import { join } from "node:path"
import { openDesk } from "../layout/desk"
import { INIT_COMMAND, removeTemporaryFolders, withMode } from "../layout/load.testing"
import { inboxMovableAt, inboxNamesAt, type Reach } from "../writes/reach"
import { answering, namesIn, put } from "../writes/writes.testing"
import { leftInItems } from "./left"
import { JOB, jobDesk, sort } from "./move.testing"

afterEach(removeTemporaryFolders)

const unlessRoot = test.skipIf(process.getuid?.() === 0)

const ITEM = "inbox/mail/unpacked"

const into = (from: string, name = from.split("/").at(-1)!) => ({ from, to: `${JOB}/${name}` })

describe("an item's folder in which no file is left", () => {
  test("goes with the folders on the way, and its source's folder stays", async () => {
    const { root, file } = await jobDesk()
    await put(root, `${ITEM}/one/two/a.txt`)
    const result = await sort(file, [into(`${ITEM}/one/two/a.txt`)])
    expect(result.emptied).toEqual([ITEM])
    expect(result.left_in_items).toBeUndefined()
    expect(await namesIn(root, "inbox")).toContain("mail")
    expect(await namesIn(root, "inbox/mail")).toEqual([])
  })

  test("goes once several things of it have left, the items in the order of the call", async () => {
    const { root, file } = await jobDesk()
    await put(root, "inbox/scans/pack/x/a")
    await put(root, `${ITEM}/one/b`)
    await put(root, `${ITEM}/two/c`)
    const from = [`${ITEM}/one/b`, "inbox/scans/pack/x/a", `${ITEM}/two/c`]
    const result = await sort(
      file,
      from.map((path) => into(path)),
    )
    expect(result.emptied).toEqual([ITEM, "inbox/scans/pack"])
    expect([await namesIn(root, "inbox/mail"), await namesIn(root, "inbox/scans")]).toEqual([[], []])
  })

  test("is not looked for where the item left whole, the last of its source too", async () => {
    const { root, file } = await jobDesk()
    await put(root, "inbox/mail/only.txt")
    const result = await sort(file, [into("inbox/mail/only.txt")])
    expect([result.emptied, result.left_in_items]).toEqual([undefined, undefined])
    expect(await namesIn(root, "inbox")).toContain("mail")
  })

  test("keeps a folder that was empty before", async () => {
    const { root, file } = await jobDesk()
    await put(root, `${ITEM}/sub/a.txt`)
    await mkdir(join(root, `${ITEM}/empty`))
    const result = await sort(file, [into(`${ITEM}/sub/a.txt`)])
    expect(result.left_in_items).toEqual([{ item: ITEM, files: 0, bytes: 0 }])
    expect(result.emptied).toBeUndefined()
    expect(await namesIn(root, ITEM)).toEqual(["empty"])
  })

  test("is kept by a file that the system leaves in a folder on the way", async () => {
    const { root, file } = await jobDesk()
    await put(root, `${ITEM}/sub/a.txt`)
    await put(root, `${ITEM}/sub/.DS_Store`)
    const result = await sort(file, [into(`${ITEM}/sub/a.txt`)])
    expect(result.left_in_items).toEqual([{ item: ITEM, files: 0, bytes: 0 }])
    expect(await namesIn(root, `${ITEM}/sub`)).toEqual([".DS_Store"])
  })

  unlessRoot("is kept where not all of it can be looked through", async () => {
    const { root, file } = await jobDesk()
    await put(root, `${ITEM}/sub/a.txt`)
    await mkdir(join(root, `${ITEM}/locked`))
    await withMode(join(root, `${ITEM}/locked`), 0o000, async () => {
      const result = await sort(file, [into(`${ITEM}/sub/a.txt`)])
      expect(result.left_in_items).toEqual([{ item: ITEM, files: 0, bytes: 0, incomplete: true }])
      expect(await namesIn(root, ITEM)).toEqual(["locked", "sub"])
    })
  })

  unlessRoot("says nothing of an item from which nothing was moved", async () => {
    const { root, file } = await jobDesk()
    await put(root, `${ITEM}/a`)
    await put(root, "inbox/scans/pack/b")
    // The old name cannot be given up, so the engine takes its new name back.
    const confirm = answering(() => chmod(join(root, ITEM), 0o500))
    try {
      const result = await sort(file, [into(`${ITEM}/a`), into("inbox/scans/pack/b")], {}, { confirm })
      expect(Object.keys(result.errors)).toEqual([`${ITEM}/a`])
      expect([result.emptied, result.left_in_items]).toEqual([["inbox/scans/pack"], undefined])
    } finally {
      await chmod(join(root, ITEM), 0o700)
    }
  })
})

const ANYWHERE: Reach = { takes: () => true, ask: "" }

/** Things that were taken out of an item, as the checks found them, whose files have left since. */
async function takenFrom(path: string) {
  const { root, file } = await jobDesk()
  await put(root, path)
  const desk = await openDesk({ options: { layout_file: file } }, INIT_COMMAND)
  const taken = await inboxMovableAt(desk, await inboxNamesAt(desk, path, ANYWHERE), path, ANYWHERE)
  await rename(join(root, path), join(root, "gone"))
  return { root, taken: [taken] }
}

describe("a folder that is another one by the time it would go", () => {
  test("is not touched", async () => {
    const { root, taken } = await takenFrom(`${ITEM}/sub/a.txt`)
    await rename(join(root, `${ITEM}/sub`), join(root, "aside"))
    await mkdir(join(root, `${ITEM}/sub`))
    expect(await leftInItems(taken)).toEqual({ left_in_items: [{ item: ITEM, files: 0, bytes: 0 }] })
    expect(await namesIn(root, ITEM)).toEqual(["sub"])
  })

  test("is not named where somebody has taken it away", async () => {
    const { root, taken } = await takenFrom(`${ITEM}/sub/a.txt`)
    await rm(join(root, ITEM), { recursive: true })
    expect(await leftInItems(taken)).toEqual({})
  })

  test("is not walked or emptied through a link", async () => {
    const { root, taken } = await takenFrom(`${ITEM}/sub/a.txt`)
    await rename(join(root, ITEM), join(root, "aside"))
    await symlink(join(root, "aside"), join(root, ITEM))
    expect(await leftInItems(taken)).toEqual({ left_in_items: [{ item: ITEM, files: 0, bytes: 0, incomplete: true }] })
    expect(await namesIn(root, "aside")).toEqual(["sub"])
  })
})
