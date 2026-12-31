import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, rename, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { openAs, refusal } from "../layout/desk.testing"
import { removeTemporaryFolders } from "../layout/load.testing"
import { realDisk, type Disk } from "../moves/disk"
import { faulty } from "../moves/moves.testing"
import { recordsHome } from "../trash/places"
import { namesIn } from "../writes/writes.testing"
import { cardDesk, known, pathsOf, putCard } from "../projects/known.testing"
import { snapshot } from "../projects/tree.testing"
import { writeNewRecord } from "./write"

afterEach(removeTemporaryFolders)

const FILE = "cards/Projects/Acme.json"

const TEXT = '{\n  "version": 1,\n  "names": [\n    "AGS"\n  ]\n}\n'

async function writing(folders: string[] = ["Projects"]) {
  const { root, file } = await cardDesk([{ name: "Projects" }], folders)
  const home = (await recordsHome(await openAs(file)))!
  const made: string[] = []
  const write = (disk: Disk = realDisk, path = FILE) => writeNewRecord(disk, home, path, TEXT, made)
  return { root, file, made, write }
}

/** The records of the desk as a reader takes them: their paths and whether each is whole. */
async function readRecords(file: string) {
  const found = await known(file)
  return found.projects.filter(({ record }) => record).map(({ path, record }) => `${path} ${record!.reading.state}`)
}

describe("writing a record", () => {
  test("makes the folders that are missing and leaves the record alone among them", async () => {
    const { root, made, write } = await writing()
    await write()
    expect(made).toEqual(["cards", "cards/Projects"])
    expect(await namesIn(root, "cards/Projects")).toEqual(["Acme.json"])
    expect(await namesIn(root, "cards/.trash")).toEqual([".gitignore"])
    expect(await Bun.file(join(root, FILE)).text()).toBe(TEXT)
  })

  test("writes over nothing", async () => {
    const { root, made, write } = await writing()
    await putCard(root, "Projects/Acme.json", "mine")
    const before = await snapshot(root)
    expect(await refusal(write())).toMatchObject({
      code: "stale",
      message: `"${FILE}" appeared while the call ran. Look at the project again, then repeat the call.`,
    })
    expect(made).toEqual([])
    const after = await snapshot(root)
    for (const path of Object.keys(before)) expect(after[path]).toBe(before[path]!)
  })

  test("leaves no half record that a reader takes, whichever step of the move is the last", async () => {
    let steps = 0
    for (let done = 0; ; done += 1) {
      const { root, file, write } = await writing(["Projects/Acme"])
      const death = faulty((coming) => coming.nth > done)
      await write(death.disk).catch(() => {})
      expect(["", "Projects/Acme there"]).toContain((await readRecords(file)).join())
      expect(await namesIn(root, "cards/Projects")).toEqual(
        expect.not.arrayContaining([expect.stringMatching(/^\.new-/)]),
      )
      if (death.fired === 0) break
      steps += 1
    }
    expect(steps).toBeGreaterThan(5)
  })

  test("is passed over by every reader while it lies where it is written", async () => {
    const { root, file } = await cardDesk([{ name: "Projects" }], ["Projects/Acme"])
    await mkdir(join(root, "cards/Projects/.new-0a1b2c"), { recursive: true })
    await writeFile(join(root, "cards/Projects/.new-0a1b2c/Acme.json"), TEXT.slice(0, 10))
    const found = await known(file)
    expect([pathsOf(found), found.strayIn, await readRecords(file)]).toEqual([["Projects/Acme"], [], []])
  })

  test("tells a failure of the system by its code, and takes away what it had begun", async () => {
    const { root, write } = await writing()
    const long = `cards/Projects/${"x".repeat(300)}.json`
    expect(await refusal(write(realDisk, long))).toMatchObject({
      code: "upstream_error",
      message: `"${long}" could not be made: ENAMETOOLONG.`,
    })
    expect(await namesIn(root, "cards/Projects")).toEqual([])
  })

  test("fails a step of the move without a trace beside the record's place", async () => {
    const { root, write } = await writing()
    const fault = faulty((coming) => coming.op === "link", "ENOTSUP")
    expect(await refusal(write(fault.disk))).toMatchObject({
      code: "invalid_argument",
      message: `"${FILE}" cannot be made: its volume makes no hard link, which writing without overwriting needs. A person writes it with their own tools.`,
      details: { reason: "no_hard_links" },
    })
    expect(await namesIn(root, "cards/Projects")).toEqual([])
  })

  test.each([
    [
      "EXDEV",
      "invalid_argument",
      "other_volume",
      `"${FILE}" cannot be made: its folder and the trash of the records do not lie on one volume, which writing without overwriting needs. A person writes it with their own tools.`,
    ],
    [
      "EACCES",
      "forbidden",
      "not_writable",
      `What "${FILE}" needs cannot be made: a folder that this call changes may not be written. Change its permissions, then try again.`,
    ],
  ])(
    "names the record where the move refuses the file that it is written in: %s",
    async (system, code, reason, told) => {
      const { root, write } = await writing()
      const fault = faulty((coming) => coming.op === "link", system)
      expect(await refusal(write(fault.disk))).toEqual({ code, message: told, details: { reason } })
      expect(await namesIn(root, "cards/Projects")).toEqual([])
    },
  )

  test("is stale where the desk has gone", async () => {
    const { root, write } = await writing()
    await rename(root, `${root}-aside`)
    expect(await refusal(write())).toMatchObject({ code: "stale" })
    await rename(`${root}-aside`, root)
  })

  test("is refused where the folder of the records is no folder", async () => {
    const { root, made, write } = await writing()
    await writeFile(join(root, "cards"), "a file")
    expect(await refusal(write())).toMatchObject({ code: "forbidden", details: { reason: "out_of_reach" } })
    expect(made).toEqual([])
  })
})
