import { afterEach, describe, expect, test } from "bun:test"
import { lstat, mkdir, readFile, readlink, rm, symlink } from "node:fs/promises"
import { join } from "node:path"
import { dyingOnceLetGo, JOB, jobDesk, sort } from "../filing/move.testing"
import { gitForm } from "../items/read.testing"
import { deskOf, foldsCase, makeFolders, removeTemporaryFolders, temporaryFolder } from "../layout/load.testing"
import { namesIn, put, recordIn, refused, writesDesk } from "../writes/writes.testing"
import { box, recordOf } from "./read.testing"
import { bring, letGo, reasonsBack } from "./restore.testing"

afterEach(removeTemporaryFolders)

const FOLDS_CASE = await foldsCase(await temporaryFolder())
await removeTemporaryFolders()

const ITEM = "inbox/mail/unpacked"
const FILE = `${ITEM}/sub/a.txt`
const LINK = `${ITEM}/sub/latest`

/** The one box in the trash of the inbox. */
async function boxIn(root: string): Promise<string> {
  const names = (await namesIn(root, "inbox/.trash")).filter((name) => /^\d{8}T/.test(name))
  expect(names).toHaveLength(1)
  return `inbox/.trash/${names[0]}`
}

/** A move of `from` out of its item whose process died once the old name was in the trash. */
async function died(desk: { root: string; file: string }, from: string, options = {}) {
  const { root, file } = desk
  await put(root, `${ITEM}/keep.txt`)
  await dyingOnceLetGo(root, from, () => sort(file, [{ from, to: `${JOB}/taken` }], options))
  return boxIn(root)
}

const WHERE: Record<string, { gone: string | undefined; made: string[] | undefined }> = {
  "its item's folder is there": { gone: undefined, made: undefined },
  "its source's folder is gone": { gone: "inbox/mail", made: ["inbox/mail", ITEM, `${ITEM}/sub`] },
}

describe("what an interrupted move out of an item left in the trash", () => {
  test.each(Object.entries(WHERE))("brings a file back where %s", async (_, { gone, made }) => {
    const desk = await jobDesk()
    const { root, file } = desk
    await put(root, FILE, "only")
    const entry = await died(desk, FILE)
    expect(await recordIn(root, entry)).toMatchObject({ from: "mail/unpacked/sub/a.txt", reason: "given_up" })
    expect(await reasonsBack(file, [{ entry, to: FILE }])).toEqual(["not_restorable"])

    await rm(join(root, `${JOB}/taken`))
    if (gone) await rm(join(root, gone), { recursive: true })
    const { restored } = await bring(file, [{ entry, to: FILE }])
    expect(restored[0]).toMatchObject({ path: FILE, ...(made && { made }) })
    expect(restored[0].made).toEqual(made)
    expect(await readFile(join(root, FILE), "utf8")).toBe("only")
  })

  test.each(Object.entries(WHERE))("brings a link back where %s", async (_, { gone, made }) => {
    const desk = await jobDesk()
    const { root, file } = desk
    await mkdir(join(root, `${ITEM}/sub`), { recursive: true })
    await symlink("elsewhere", join(root, LINK))
    const entry = await died(desk, LINK)

    if (gone) await rm(join(root, gone), { recursive: true })
    const { restored } = await bring(file, [{ entry, to: LINK }])
    expect(restored[0]).toMatchObject({ path: LINK, kind: "link" })
    expect(restored[0].made).toEqual(made)
    expect(await readlink(join(root, LINK))).toBe("elsewhere")
  })

  test("is made again for the owner alone where the inbox is restricted", async () => {
    const areas = [{ name: "Projects", form: { kept: ["docs"] } }]
    const inbox = { folder: "inbox", audience: "restricted" }
    const desk = await deskOf(areas, ["Projects/Acme"], { inbox })
    await makeFolders(desk.root, JOB)
    await put(desk.root, FILE, "only")
    const options = { clearance: "restricted" }
    const named = { from: FILE, to: `${JOB}/taken`, wider_audience: "private" }
    await put(desk.root, `${ITEM}/keep.txt`)
    await dyingOnceLetGo(desk.root, FILE, () => sort(desk.file, [named], options))
    const entry = await boxIn(desk.root)

    await rm(join(desk.root, `${JOB}/taken`))
    await rm(join(desk.root, "inbox/mail"), { recursive: true })
    await bring(desk.file, [{ entry, to: FILE }], options)
    for (const path of ["inbox/mail", ITEM, `${ITEM}/sub`]) {
      expect((await lstat(join(desk.root, path))).mode & 0o777).toBe(0o700)
    }
  })
})

describe("a record of the inbox that leads below an item", () => {
  test("brings a folder back into its item", async () => {
    const { root, file } = await writesDesk()
    const entry = await box(root, "inbox", 1, recordOf("mail/unpacked/shots", { kind: "folder" }), { item: false })
    await put(root, `${entry}/item/shots/a.png`)
    const { restored } = await bring(file, [{ entry, to: `${ITEM}/shots` }])
    expect(restored[0].path).toBe(`${ITEM}/shots`)
  })

  test("goes through no link and into no repository", async () => {
    const { root, file } = await writesDesk()
    await gitForm(root, `${ITEM}/repo/.git`)
    await symlink(join(root, "Projects/Ledger"), join(root, `${ITEM}/link`))
    const asked = []
    for (const [index, path] of ["link/a", "repo/a", "repo/sub/a"].entries()) {
      const entry = await box(root, "inbox", index + 1, recordOf(`mail/unpacked/${path}`))
      asked.push({ entry, to: `${ITEM}/${path}` })
    }
    expect(await reasonsBack(file, asked)).toEqual(["out_of_reach", "out_of_reach", "out_of_reach"])
    expect(await namesIn(root, "Projects/Ledger")).toEqual([])
    expect(await namesIn(root, `${ITEM}/repo`)).toEqual([".git"])
  })

  test("goes into an item that holds a file called .git, which makes no repository", async () => {
    const { root, file } = await writesDesk()
    await put(root, `${ITEM}/.git`, "gitdir: /elsewhere")
    await put(root, `${ITEM}/sub/.git`, "gitdir: /elsewhere")
    const entry = await box(root, "inbox", 1, recordOf("mail/unpacked/sub/a.txt"))
    const { restored } = await bring(file, [{ entry, to: FILE }])
    expect(restored[0].path).toBe(FILE)
  })

  test("leads into no trash of the inbox", async () => {
    const { root, file } = await writesDesk()
    const entry = await box(root, "inbox", 1, recordOf(".trash/held/a"))
    expect(await reasonsBack(file, [{ entry, to: "inbox/.trash/held/a" }])).toEqual(["not_restorable"])
    expect(await namesIn(root, "inbox/.trash")).not.toContain("held")
  })

  test("takes a folder that a sender called .git back to where a discard took it from", async () => {
    const { root, file } = await writesDesk()
    await put(root, "inbox/mail/.git/readme.txt", "no repository")
    const [item] = await letGo(file, ["inbox/mail/.git"])
    await bring(file, [item!])
    expect(await readFile(join(root, "inbox/mail/.git/readme.txt"), "utf8")).toBe("no repository")
  })

  test.skipIf(FOLDS_CASE)("takes a repository's history under a name that the volume keeps apart from it", async () => {
    const { root, file } = await writesDesk()
    await gitForm(root, "inbox/mail/.GIT")
    const [item] = await letGo(file, ["inbox/mail/.GIT"])
    expect((await bring(file, [item!])).restored[0].path).toBe("inbox/mail/.GIT")
  })

  test("changes nothing of what a discard takes, which is a whole item", async () => {
    const { root, file } = await writesDesk()
    await put(root, FILE)
    expect((await refused(file, [FILE])).details).toEqual({ reason: "out_of_reach" })
  })
})
