import { afterEach, describe, expect, test } from "bun:test"
import { link, mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { withEntryLimit } from "../drafts/read.testing"
import { deskOf, removeTemporaryFolders } from "../layout/load.testing"
import { toDeleteRecord, toFreeSpace } from "../trash/free-space"
import { boxName } from "../trash/read.testing"
import { emptyPeople, putPerson, ROLODEX } from "./read.testing"
import {
  boxes,
  editing,
  emptyCommand,
  janeDesk,
  letGo,
  peopleBox,
  PEOPLE_TRASH,
  recordWith,
  versions,
} from "./version.testing"

afterEach(removeTemporaryFolders)

const day = (nth: number) => ({ discarded: `2026-01-0${nth}T00:00:00.000Z` })

/** Three versions of Jane and one of Sam, made by hand, the box of the number being that of the day. */
async function listDesk() {
  const desk = await janeDesk()
  await peopleBox(desk.root, 1, "jane-doe.json", recordWith("Jane Old"), { ...day(1), reason: "replaced" })
  await peopleBox(desk.root, 2, "sam.json", recordWith("Sam Roe"), day(2))
  await peopleBox(desk.root, 3, "jane-doe.json", recordWith("Jane Doe"), day(3))
  await peopleBox(desk.root, 4, "jane-doe.json", "{", day(4))
  return desk
}

const entryOf = (nth: number) => `${PEOPLE_TRASH}/${boxName(nth)}`

const entriesOf = (result: Record<string, any>) => result.entries.map(({ entry }: { entry: string }) => entry)

describe("the versions in the trash of the records of people", () => {
  test("are given the last one first, with the first name where it can be read", async () => {
    const { root, file } = await listDesk()
    const result = await versions(file)
    expect(entriesOf(result)).toEqual([4, 3, 2, 1].map(entryOf))
    expect(result.entries.map(({ name }: { name?: string }) => name)).toEqual([
      undefined,
      "Jane Doe",
      "Sam Roe",
      "Jane Old",
    ])
    expect(result.entries[3]).toEqual({
      entry: entryOf(1),
      person: "jane-doe",
      name: "Jane Old",
      discarded: "2026-01-01T00:00:00.000Z",
      days: expect.any(Number),
      reason: "replaced",
    })
    expect(result).toMatchObject({ root, entries_total: 4 })
    expect(result.to_free_space).toContain(emptyCommand(file))
    expect(Object.keys(result)).not.toContain("unread")
    expect(Object.keys(result)).not.toContain("people")
  })

  test("are those of one record where person names its file, by the spelling where one has it", async () => {
    const { file } = await listDesk()
    for (const person of ["sam", "SAM"]) {
      expect(entriesOf(await versions(file, { person }))).toEqual([entryOf(2)])
    }
    expect(await versions(file, { person: "Sam Roe" })).toEqual({
      root: expect.any(String),
      entries: [],
      entries_total: 0,
    })
  })

  test("of one record come with the command that deletes those alone", async () => {
    const { file } = await listDesk()
    const all = await versions(file)
    const sam = await versions(file, { person: "SAM" })
    expect(all.to_free_space).toBe(toFreeSpace(emptyPeople(file)))
    expect(sam.to_free_space).toBe(toDeleteRecord(emptyPeople(file, "SAM")))
  })

  test("come in pages, and a cursor continues only the list that gave it", async () => {
    const { file } = await listDesk()
    const first = await versions(file, { limit: 3 })
    expect([entriesOf(first), first.entries_total]).toEqual([[4, 3, 2].map(entryOf), 4])
    const rest = await versions(file, { limit: 3, cursor: first.cursor })
    expect([entriesOf(rest), rest.cursor]).toEqual([[entryOf(1)], undefined])
    const other = versions(file, { person: "sam", cursor: first.cursor })
    await expect(other).rejects.toMatchObject({ code: "invalid_argument" })
  })

  test("are what a discard and a change leave, a restore aside", async () => {
    const { file } = await janeDesk()
    const { replaced } = await editing.call(file, { person: "jane-doe", add_notes: ["Writes late."] })
    const { entry } = await letGo(file, "jane-doe")
    const rows = (await versions(file)).entries
    expect(Object.fromEntries(rows.map((row: any) => [row.entry, row.reason]))).toEqual({
      [replaced]: "replaced",
      [entry]: "discarded",
    })
  })

  test("leave out leftovers and empty boxes, and name what nobody can place under unread", async () => {
    const { root, file } = await janeDesk()
    await peopleBox(root, 1, "sam.json", undefined, day(1))
    await peopleBox(root, 2, "moved.json", "x", { ...day(2), reason: "given_up" })
    await link(join(root, entryOf(2), "item/moved.json"), join(root, ROLODEX, "kept.json"))
    await peopleBox(root, 3, "Projects/Acme.json", "x")
    await peopleBox(root, 4, ".jane.json", "x")
    await peopleBox(root, 5, "../x.json", "x")
    const folder = await peopleBox(root, 6, "sam.json", undefined, { kind: "folder" })
    await mkdir(join(root, folder, "item/sam.json"))
    await mkdir(join(root, entryOf(7)))
    await writeFile(join(root, PEOPLE_TRASH, "stray"), "x")

    const result = await versions(file)
    expect([result.entries, result.entries_total, result.to_free_space]).toEqual([[], 0, undefined])
    expect(result.unread).toEqual([entryOf(3), entryOf(4), entryOf(5), entryOf(6), entryOf(7), `${PEOPLE_TRASH}/stray`])
    expect(result.unread_total).toBe(6)
  })

  test("hold what an interrupted write left as the only copy", async () => {
    const { root, file } = await janeDesk()
    await peopleBox(root, 1, "sam.json", recordWith("Sam Roe"), { reason: "given_up" })
    expect((await versions(file)).entries).toMatchObject([{ person: "sam", name: "Sam Roe", reason: "given_up" }])
  })

  test("are none where nothing was let go, and the other methods say nothing of them", async () => {
    const { root, file } = await janeDesk()
    expect((await versions(file)).entries).toEqual([])
    expect(await boxes(root)).toEqual([])
    await expect(versions(file, { query: "x" })).rejects.toThrow('Method discarded takes no "query".')
  })

  test("are asked for only where the layout names a folder for the records", async () => {
    const { file } = await deskOf([])
    await expect(versions(file)).rejects.toMatchObject({ details: { reason: "no_people" } })
  })

  test("say nothing of the records that are broken now", async () => {
    const { root, file } = await listDesk()
    await putPerson(root, "broken.json", "{")
    expect(Object.keys(await versions(file))).not.toContain("broken_records")
  })

  test("that were not all looked at are said to be unread", async () => {
    const { file } = await listDesk()
    await withEntryLimit(2, async () => {
      const result = await versions(file)
      expect(result).toMatchObject({ entries_total: 2, unread: [PEOPLE_TRASH], limit_reached: true })
    })
  })
})
