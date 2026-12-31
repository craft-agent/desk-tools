import { afterEach, describe, expect, test } from "bun:test"
import { link, mkdir, rm, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { deskOf, removeTemporaryFolders, withMode } from "../layout/load.testing"
import { ROOT } from "../projects/calls.testing"
import { snapshot } from "../projects/tree.testing"
import { boxName } from "../trash/read.testing"
import { ROLODEX } from "./read.testing"
import { boxes, janeDesk, JANE_CARD, peopleBox, PEOPLE_TRASH, recordWith, restoring } from "./version.testing"

afterEach(removeTemporaryFolders)

const RECORD = recordWith("Jane Doe")

const reasonOf = ({ details }: { details: unknown }) => (details as { reason: string }).reason

/** The refusal of a call, with a proof that nothing on the desk has changed. */
async function refusedWhole(root: string, file: string, entry: string, args = {}, options = {}) {
  const before = await snapshot(root)
  const told = await restoring.refused(file, { entry, ...args }, options)
  expect(await snapshot(root)).toEqual(before)
  return told
}

/** A desk on which the record of `sam`, who is not there, lies in one box. */
async function boxDesk(from = "sam.json", text: string | undefined = RECORD, changes = {}) {
  const desk = await janeDesk()
  return { ...desk, entry: await peopleBox(desk.root, 1, from, text, changes) }
}

describe("bringing a record back is refused", () => {
  test("where the layout names no folder for the records of people", async () => {
    const { root, file } = await deskOf([])
    expect(reasonOf(await refusedWhole(root, file, `${PEOPLE_TRASH}/${boxName(1)}`))).toBe("no_people")
  })

  test.each([
    `${PEOPLE_TRASH}/${boxName(9)}`,
    `${PEOPLE_TRASH}/not-a-box`,
    `${PEOPLE_TRASH}/${boxName(1)}/item`,
    `${PEOPLE_TRASH}`,
    `${ROLODEX}/${boxName(1)}`,
    `cards/.trash/${boxName(1)}`,
    `Projects/Acme/.trash/${boxName(1)}`,
    `inbox/.trash/${boxName(1)}`,
    `.trash/${boxName(1)}`,
    `Vault/Merger/.trash/${boxName(1)}`,
    `Projects/Nobody/.trash/${boxName(1)}`,
    `../${PEOPLE_TRASH}/${boxName(1)}`,
    `/${PEOPLE_TRASH}/${boxName(1)}`,
    JANE_CARD,
    "",
  ])("as an entry that is not there, for %j", async (entry) => {
    const { root, file } = await boxDesk()
    await mkdir(join(root, "cards/.trash", boxName(1)), { recursive: true })
    await mkdir(join(root, "Projects/Acme/.trash", boxName(1)), { recursive: true })
    const told = await refusedWhole(root, file, entry)
    expect(told).toEqual({
      code: "not_found",
      message: `There is no entry "${entry}" in a trash.`,
      details: { reason: "unknown_item" },
    })
  })

  test("as an entry that is not there, where these records have no trash", async () => {
    const { root, file } = await janeDesk()
    expect(reasonOf(await refusedWhole(root, file, `${PEOPLE_TRASH}/${boxName(1)}`))).toBe("unknown_item")
  })

  test("for a box that is no folder of its own", async () => {
    const { root, file } = await boxDesk()
    await symlink(boxName(1), join(root, PEOPLE_TRASH, boxName(2)))
    expect(reasonOf(await refusedWhole(root, file, `${PEOPLE_TRASH}/${boxName(2)}`))).toBe("out_of_reach")
  })

  test.each([
    "../x.json",
    "../../Projects/Acme.json",
    "Projects/Acme.json",
    ".jane.json",
    "..json",
    "sam.txt",
    "sam",
    "a\\b\u0000.json",
  ])("for a box whose record leads to %j", async (from) => {
    const { root, file } = await janeDesk()
    const entry = await peopleBox(root, 1, "sam.json", RECORD, { from })
    await writeFile(join(root, entry, "item", from.split("/").at(-1)!.replaceAll("\0", "")), RECORD)
    await rm(join(root, entry, "item/sam.json"))
    expect(reasonOf(await refusedWhole(root, file, entry))).toBe("not_restorable")
  })

  test("for a box of a folder, which no record is", async () => {
    const { root, file } = await janeDesk()
    const entry = await peopleBox(root, 1, "sam.json", undefined, { kind: "folder" })
    await mkdir(join(root, entry, "item/sam.json"))
    expect(reasonOf(await refusedWhole(root, file, entry))).toBe("not_restorable")
  })

  test.each([
    ["holds nothing", (root: string, entry: string) => rm(join(root, entry, "item/sam.json")), "holds nothing"],
    ["has no record", (root: string, entry: string) => rm(join(root, entry, "record.json")), "has no record"],
    ["holds two files", (root: string, entry: string) => writeFile(join(root, entry, "item/other"), "x"), "made out"],
  ])("for a box that %s", async (_, change, words) => {
    const { root, file, entry } = await boxDesk()
    await change(root, entry)
    const told = await refusedWhole(root, file, entry)
    expect(reasonOf(told)).toBe("not_restorable")
    expect(told.message).toContain(words)
  })

  test("for a box whose file has another name than its record says", async () => {
    const { root, file, entry } = await boxDesk("sam.json", undefined)
    await writeFile(join(root, entry, "item/other.json"), RECORD)
    expect(reasonOf(await refusedWhole(root, file, entry))).toBe("not_restorable")
  })

  test("for a leftover, before the place that it names is looked at", async () => {
    const { root, file, entry } = await boxDesk("jane-doe.json", RECORD, { reason: "given_up" })
    await link(join(root, entry, "item/jane-doe.json"), join(root, ROLODEX, "other.json"))
    const told = await refusedWhole(root, file, entry)
    expect(told.message).toContain("is a leftover")
  })

  test("where the name is taken by a record, a folder or a link", async () => {
    const { root, file, entry } = await boxDesk()
    const at = join(root, ROLODEX, "sam.json")
    for (const [put, args] of [
      [() => writeFile(at, RECORD), {}],
      [() => mkdir(at), { replace: true }],
      [() => symlink("jane-doe.json", at), { replace: true }],
    ] as const) {
      await put()
      expect(reasonOf(await refusedWhole(root, file, entry, args))).toBe("taken")
      await rm(at, { recursive: true })
    }
  })

  test.skipIf(ROOT)("where the folder of the records may not be written", async () => {
    const { root, file, entry } = await boxDesk()
    await withMode(join(root, ROLODEX), 0o500, async () => {
      expect(reasonOf(await refusedWhole(root, file, entry))).toBe("not_writable")
    })
  })

  test.skipIf(ROOT)("where a folder of the box may not be looked into", async () => {
    const { root, file, entry } = await boxDesk()
    await withMode(join(root, entry, "item"), 0o000, async () => {
      expect((await restoring.refused(file, { entry })).code).toBe("forbidden")
    })
  })

  test("where the prompt is longer than a person can read there", async () => {
    const long = "n".repeat(100)
    const { root, file, entry } = await boxDesk(`${long}.json`, recordWith(long))
    const before = await snapshot(root)
    const run = restoring.call(file, { entry }, { prompt_max_chars: 300 })
    await expect(run).rejects.toMatchObject({ details: { reason: "too_many" } })
    expect(await snapshot(root)).toEqual(before)
  })
})

describe("bringing a record back", () => {
  test("takes the folders of an entry in any spelling that a volume takes for them", async () => {
    const { file } = await boxDesk()
    const told = await restoring.call(file, { entry: `${ROLODEX.toUpperCase()}/.TRASH/${boxName(1)}` })
    expect(told.person.person).toBe("sam")
  })

  test("finishes a call that was interrupted with the file under both names", async () => {
    const { root, file, entry } = await boxDesk()
    await link(join(root, entry, "item/sam.json"), join(root, ROLODEX, "sam.json"))
    await restoring.call(file, { entry })
    expect((await snapshot(join(root, ROLODEX)))["sam.json"]).toContain("Jane Doe")
    expect(await boxes(root)).toEqual([])
  })
})
