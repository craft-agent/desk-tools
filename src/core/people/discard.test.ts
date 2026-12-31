import { afterEach, describe, expect, test } from "bun:test"
import { chmod, readdir, readFile, utimes } from "node:fs/promises"
import { join } from "node:path"
import { refusal } from "../layout/desk.testing"
import { removeTemporaryFolders } from "../layout/load.testing"
import { context } from "../projects/calls.testing"
import { toDeleteRecord } from "../trash/free-space"
import { emptyPeople, putPerson } from "./read.testing"
import {
  boxes,
  bringBack,
  discarding,
  editing,
  JANE_CARD,
  janeDesk,
  letGo,
  PEOPLE_TRASH,
  recordText,
  recordWith,
  restoring,
  stateOfRecord,
} from "./version.testing"

afterEach(removeTemporaryFolders)

/** A record of Jane with a time and a mode of its own. */
async function agedDesk() {
  const desk = await janeDesk()
  const at = join(desk.root, JANE_CARD)
  await chmod(at, 0o640)
  await utimes(at, new Date("2024-05-06T07:08:09Z"), new Date("2024-05-06T07:08:09Z"))
  return desk
}

describe("the record of a person", () => {
  test("goes into the trash of these records and comes back as it was", async () => {
    const { root, file } = await agedDesk()
    const before = await stateOfRecord(root)

    const gone = await letGo(file, "jane-doe")
    expect(gone).toEqual({
      root,
      person: "jane-doe",
      entry: `${PEOPLE_TRASH}/${(await boxes(root))[0]}`,
      to_free_space: toDeleteRecord(emptyPeople(file, "jane-doe")),
    })
    expect(await readdir(join(root, "rolodex"))).toEqual([".trash"])

    const back = await bringBack(file, gone.entry)
    expect(back.person).toMatchObject({ person: "jane-doe", names: ["Jane Doe"] })
    expect(await stateOfRecord(root)).toEqual(before)
    expect(await boxes(root)).toEqual([])
  })

  test("is found by the only name that it has, or by any spelling of its file's", async () => {
    for (const person of ["jane doe", "JANE-DOE"]) {
      const { root, file } = await janeDesk()
      expect((await letGo(file, person)).person).toBe("jane-doe")
      expect(await boxes(root)).toHaveLength(1)
    }
  })

  test("goes as well where it is broken, by the name of its file, and comes back broken", async () => {
    const { root, file } = await janeDesk()
    await putPerson(root, "sam.json", '{"version": 1, "names": "Sam"')
    const described = await discarding.describeCall(file, { person: "sam" })
    expect(described.facts!.map(({ label }) => label)).toEqual(["Way back"])

    const gone = await letGo(file, "sam")
    const back = await bringBack(file, gone.entry)
    expect(back.person).toEqual({ person: "sam", names: [] })
    expect(back.broken_records.map(({ file: broken }: { file: string }) => broken)).toEqual(["rolodex/sam.json"])
    expect(back.broken_records_total).toBe(1)
    expect(await recordText(root, "sam")).toBe('{"version": 1, "names": "Sam"')
  })

  test("that a change replaced comes back with the bytes, the time, the mode and the number it had", async () => {
    const { root, file } = await agedDesk()
    const before = await stateOfRecord(root)
    const { replaced } = await editing.call(file, { person: "jane-doe", add_notes: ["Writes late."] })
    const changed = await stateOfRecord(root)

    const back = await bringBack(file, replaced, { replace: true })
    expect(await stateOfRecord(root)).toEqual(before)
    expect(back.person.notes).toEqual(["Short messages."])
    expect(back.replaced).not.toBe(replaced)

    const again = await bringBack(file, back.replaced, { replace: true })
    expect(await stateOfRecord(root)).toEqual(changed)
    expect(await boxes(root)).toEqual([again.replaced.split("/").at(-1)])
  })

  test("comes back over a newer one, which can be brought back in turn", async () => {
    const { root, file } = await agedDesk()
    const older = await stateOfRecord(root)
    const { entry } = await letGo(file, "jane-doe")
    await putPerson(root, "jane-doe.json", recordWith("Jane Smith"))
    const newer = await stateOfRecord(root)

    const back = await bringBack(file, entry, { replace: true })
    expect(await stateOfRecord(root)).toEqual(older)
    expect(await readFile(join(root, back.replaced, "item/jane-doe.json"), "utf8")).toBe(newer.text)

    await bringBack(file, back.replaced, { replace: true })
    expect(await stateOfRecord(root)).toEqual(newer)
  })

  test("is let go and brought back only as the prompt showed it", async () => {
    const { root, file } = await janeDesk()
    const described = await discarding.describeCall(file, { person: "jane-doe" })
    await putPerson(root, "jane-doe.json", recordWith("Jane Doe", "Jane"))
    const run = discarding.execute(file, { person: "jane-doe" }, { ...context(file), described })
    expect((await refusal(run)).code).toBe("stale")
    expect(await boxes(root)).toEqual([])
  })

  test("that is gone since the prompt is stale", async () => {
    const { file } = await janeDesk()
    const described = await discarding.describeCall(file, { person: "jane-doe" })
    await letGo(file, "jane-doe")
    const run = discarding.execute(file, { person: "jane-doe" }, { ...context(file), described })
    expect((await refusal(run)).code).toBe("stale")
  })

  test.each([
    ["the version", (root: string, entry: string) => join(root, entry, "item/jane-doe.json")],
    ["what gives way", (root: string) => join(root, JANE_CARD)],
  ])("is not brought back where %s changed since the prompt", async (_, changed) => {
    const { root, file } = await janeDesk()
    const { replaced } = await editing.call(file, { person: "jane-doe", add_notes: ["Writes late."] })
    const args = { entry: replaced, replace: true }
    const described = await restoring.describeCall(file, args)
    const at = changed(root, replaced)
    await utimes(at, new Date("2020-01-01T00:00:00Z"), new Date("2020-01-01T00:00:00Z"))
    const run = restoring.execute(file, args, { ...context(file), described })
    expect((await refusal(run)).code).toBe("stale")
    expect(await boxes(root)).toHaveLength(1)
  })
})
