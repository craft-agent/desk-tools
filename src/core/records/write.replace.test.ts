import { afterEach, describe, expect, test } from "bun:test"
import { chmod, mkdir, readFile, rename, symlink, unlink, utimes, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { openAs, refusal } from "../layout/desk.testing"
import { removeTemporaryFolders } from "../layout/load.testing"
import { realDisk, type Disk } from "../moves/disk"
import { lookAt } from "../moves/identity"
import { faulty, systemError } from "../moves/moves.testing"
import { recordsHome } from "../trash/places"
import { namesIn } from "../writes/writes.testing"
import { ROOT } from "../projects/calls.testing"
import { cardDesk } from "../projects/known.testing"
import { modeOf, snapshot } from "../projects/tree.testing"
import { replaceRecord } from "./write"

afterEach(removeTemporaryFolders)

const FILE = "cards/Projects/Acme.json"

const OLD = '{"version":1,"names":["AGS"]}'

const NEW = '{"version":1,"names":["AGS","Beta"]}'

/** A desk with a record, and the writing of a new text over it as it was found. */
async function replacing() {
  const { root, file } = await cardDesk([{ name: "Projects" }], ["Projects"], { "Projects/Acme": OLD })
  const home = (await recordsHome(await openAs(file)))!
  const at = join(home.at, "Projects/Acme.json")
  const found = (await lookAt(realDisk, at))!
  const write = (disk: Disk = realDisk) => replaceRecord(disk, home, FILE, { at, found }, NEW)
  return { root, at, write }
}

const textAt = (root: string, path: string) => readFile(join(root, path), "utf8")

/** Where the version before lies in the entry that a write resolves with. */
const oldIn = (entry: string) => `${entry}/item/Acme.json`

describe("writing over a record", () => {
  test("leaves the new text in its place and the old one in the trash of the records", async () => {
    const { root, write } = await replacing()
    const entry = await write()
    expect(entry).toStartWith("cards/.trash/")
    expect([await textAt(root, FILE), await textAt(root, oldIn(entry))]).toEqual([NEW, OLD])
    expect(await namesIn(root, "cards/Projects")).toEqual(["Acme.json"])
  })

  test.each([0o600, 0o640, 0o664, 0o400])("keeps the mode %i of the old file", async (mode) => {
    const { root, at, write } = await replacing()
    await chmod(at, mode)
    await write()
    expect(await modeOf(root, FILE)).toBe(mode)
  })

  test.each([
    ["a byte more", (at: string) => writeFile(at, `${OLD}\n`)],
    ["another time", (at: string) => utimes(at, new Date(), new Date("2020-01-01T00:00:00Z"))],
    ["a file of the same bytes", async (at: string) => (await writeFile(`${at}~`, OLD), rename(`${at}~`, at))],
    ["nothing", (at: string) => unlink(at)],
  ])("is stale where %s lies there by then, and nothing changes", async (_, change) => {
    const { root, at, write } = await replacing()
    await change(at)
    const before = await snapshot(join(root, "cards/Projects"))
    expect(await refusal(write())).toMatchObject({ code: "stale" })
    expect(await snapshot(join(root, "cards/Projects"))).toEqual(before)
  })

  test.each([
    ["the records", "cards", "Aside/Projects/Acme.json"],
    ["the area", "cards/Projects", "Aside/Acme.json"],
  ])("is refused where the folder of %s has become a link", async (_, folder, moved) => {
    const { root, write } = await replacing()
    await rename(join(root, folder), join(root, "Aside"))
    await symlink(join(root, "Aside"), join(root, folder))
    expect(await refusal(write())).toMatchObject({ code: "forbidden", details: { reason: "out_of_reach" } })
    expect(await textAt(root, moved)).toBe(OLD)
  })

  test.each([
    ["ENOTSUP", "invalid_argument", "no_hard_links", `"${FILE}" cannot be made: its volume makes no hard link`],
    ["EXDEV", "invalid_argument", "other_volume", `"${FILE}" cannot be made: its folder and the trash of the records`],
    ["EACCES", "forbidden", "not_writable", `What "${FILE}" needs cannot be made`],
  ])("names the record where the move refuses at %s", async (system, code, reason, told) => {
    const { root, write } = await replacing()
    const fault = faulty((coming) => coming.op === "link", system)
    const refused = await refusal(write(fault.disk))
    expect(refused).toMatchObject({ code, details: { reason } })
    expect(refused.message).toStartWith(told)
    expect(refused.message).not.toContain(".new-")
    expect([await textAt(root, FILE), await namesIn(root, "cards/Projects")]).toEqual([OLD, ["Acme.json"]])
  })

  test("says where the old record was left, in a refusal that names the record", async () => {
    const { root, at, write } = await replacing()
    const disk: Disk = {
      ...realDisk,
      async link(from, to) {
        if (to === at) throw systemError("EACCES", "link")
        return realDisk.link(from, to)
      },
    }
    const told = await refusal(write(disk))
    const kept = (told.details as { lies: { at: string }[] }).lies[0]!.at
    expect(told).toEqual({
      code: "forbidden",
      message: `What "${FILE}" needs cannot be made: a folder that this call changes may not be written. Change its permissions, then try again. A file of "${FILE}" lies at "${kept}".`,
      details: { reason: "not_writable", lies: [{ path: FILE, at: kept }] },
    })
    expect(await textAt(root, kept)).toBe(OLD)
  })

  test.skipIf(ROOT)("is refused where the folder of the area may not be written", async () => {
    const { root, write } = await replacing()
    await chmod(join(root, "cards/Projects"), 0o500)
    expect(await refusal(write())).toMatchObject({ code: "forbidden", details: { reason: "not_writable" } })
    await chmod(join(root, "cards/Projects"), 0o700)
    expect(await textAt(root, FILE)).toBe(OLD)
  })

  test("is stale where another file takes the name right after the old one has left it", async () => {
    const { root, at, write } = await replacing()
    let taken = false
    const disk: Disk = {
      ...realDisk,
      async link(from, to) {
        if (to === at && !taken) {
          taken = true
          await writeFile(at, "another")
        }
        return realDisk.link(from, to)
      },
    }
    const told = await refusal(write(disk))
    expect(told.code).toBe("stale")
    const [{ at: kept }] = (told.details as { lies: { at: string }[] }).lies as [{ at: string }]
    expect(told.message).toBe(
      `"${FILE}" appeared while the call ran. Look at the project again, then repeat the call. The version before lies at "${kept}".`,
    )
    expect([await textAt(root, FILE), await textAt(root, kept)]).toEqual(["another", OLD])
  })

  test("leaves the old text somewhere, whichever step of the move is the last", async () => {
    let steps = 0
    for (let done = 0; ; done += 1) {
      const { root, write } = await replacing()
      const death = faulty((coming) => coming.nth > done)
      await write(death.disk).catch(() => {})
      const texts = Object.values(await snapshot(join(root, "cards")))
      expect(texts.some((entry) => entry.endsWith(OLD))).toBe(true)
      const now = await textAt(root, FILE).catch(() => "")
      expect(["", OLD, NEW]).toContain(now)
      if (death.fired === 0) break
      steps += 1
    }
    expect(steps).toBeGreaterThan(8)
  })
})
