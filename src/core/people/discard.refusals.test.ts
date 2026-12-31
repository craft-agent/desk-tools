import { afterEach, describe, expect, spyOn, test } from "bun:test"
import { mkdir, rm, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { refusal } from "../layout/desk.testing"
import { deskOf, removeTemporaryFolders, withMode } from "../layout/load.testing"
import { realDisk } from "../moves/disk"
import { ROOT } from "../projects/calls.testing"
import { snapshot } from "../projects/tree.testing"
import { putPerson, ROLODEX } from "./read.testing"
import { boxes, discarding, JANE_CARD, janeDesk, PEOPLE_TRASH, recordWith } from "./version.testing"

afterEach(removeTemporaryFolders)

/** The refusal of a call, with a proof that nothing on the desk has changed. */
async function refusedWhole(root: string, file: string, person: string, options = {}) {
  const before = await snapshot(root)
  const told = await discarding.refused(file, { person }, options)
  expect(await snapshot(root)).toEqual(before)
  return told
}

const reasonOf = ({ details }: { details: unknown }) => (details as { reason: string }).reason

describe("letting a record go is refused", () => {
  test("where the layout names no folder for the records of people", async () => {
    const { root, file } = await deskOf([])
    expect(reasonOf(await refusedWhole(root, file, "jane-doe"))).toBe("no_people")
  })

  test("for a name that nobody has, a part of one, and a handle", async () => {
    const { root, file } = await janeDesk({ sam: { names: ["Sam Roe"], handles: { github: ["samroe"] } } })
    for (const given of ["nobody", "Roe", "samroe"]) {
      expect(reasonOf(await refusedWhole(root, file, given))).toBe("unknown_person")
    }
  })

  test("for a name that several people have, with all of them", async () => {
    const { root, file } = await janeDesk({ other: { names: ["Jane Doe"] } })
    const told = await refusedWhole(root, file, "Jane Doe")
    expect(told.details).toEqual({ reason: "ambiguous", people: ["jane-doe", "other"] })
  })

  test.each([
    ["a folder", (at: string) => mkdir(at)],
    ["a link", (at: string) => symlink("jane-doe.json", at)],
  ])("where %s is at the place of the record", async (_, put) => {
    const { root, file } = await janeDesk()
    await put(join(root, ROLODEX, "sam.json"))
    expect(reasonOf(await refusedWhole(root, file, "sam"))).toBe("taken")
  })

  test("where the folder of the records is a link", async () => {
    const { root, file } = await janeDesk()
    await rm(join(root, ROLODEX), { recursive: true })
    await mkdir(join(root, "elsewhere"))
    await symlink("elsewhere", join(root, ROLODEX))
    expect(reasonOf(await refusedWhole(root, file, "jane-doe"))).toBe("out_of_reach")
  })

  test("where the trash of these records is no folder", async () => {
    const { root, file } = await janeDesk()
    await writeFile(join(root, PEOPLE_TRASH), "x")
    expect(reasonOf(await refusedWhole(root, file, "jane-doe"))).toBe("out_of_reach")
  })

  test.skipIf(ROOT)("where the folder of the records may not be written", async () => {
    const { root, file } = await janeDesk()
    await withMode(join(root, ROLODEX), 0o500, async () => {
      expect(reasonOf(await refusedWhole(root, file, "jane-doe"))).toBe("not_writable")
    })
  })

  test("where the prompt is longer than a person can read there", async () => {
    const long = "n".repeat(100)
    const { root, file } = await janeDesk({ [long]: { names: [long] } })
    const options = { prompt_max_chars: 300 }
    const run = discarding.describeCall(file, { person: long }, options)
    expect(reasonOf(await refusal(run))).toBe("too_many")
    expect(reasonOf(await refusal(discarding.call(file, { person: long }, options)))).toBe("too_many")
    expect(await boxes(root)).toEqual([])
  })

  test("where the volume makes no hard link, and nothing has moved", async () => {
    const { root, file } = await janeDesk()
    const spy = spyOn(realDisk, "link").mockRejectedValue(Object.assign(new Error("no"), { code: "EPERM" }))
    const told = await refusal(discarding.call(file, { person: "jane-doe" })).finally(() => spy.mockRestore())
    expect(reasonOf(told)).toBe("no_hard_links")
    expect(await boxes(root)).toEqual([])
    expect(Object.keys(await snapshot(join(root, ROLODEX)))).toContain("jane-doe.json")
  })

  test("that another program saved over meanwhile, and the result names the file that stays", async () => {
    const { root, file } = await janeDesk()
    const at = join(root, JANE_CARD)
    const rename = realDisk.rename
    const spy = spyOn(realDisk, "rename").mockImplementation(async (from, to) => {
      if (from === at) {
        await putPerson(root, ".saved", recordWith("Jane Smith"))
        await rename(join(root, ROLODEX, ".saved"), at)
      }
      await rename(from, to)
    })
    const gone = await discarding.call(file, { person: "jane-doe" }).finally(() => spy.mockRestore())
    expect(gone.newer).toBe(JANE_CARD)
    expect((await snapshot(join(root, ROLODEX)))["jane-doe.json"]).toContain("Jane Smith")
    expect((await snapshot(join(root, gone.entry)))["item/jane-doe.json"]).toContain("Jane Doe")
  })
})
