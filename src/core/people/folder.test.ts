import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, rmdir, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders, temporaryFolder, withMode } from "../layout/load.testing"
import { find, JANE, list, namesOf, peopleDesk, putPerson, ROLODEX } from "./read.testing"

afterEach(removeTemporaryFolders)

describe("what lies in the folder", () => {
  test("is named where it is broken, and nobody is found by what it says", async () => {
    const { file, root } = await peopleDesk({ jane: JANE, sam: { names: ["Sam"], time_zone: "x" } })
    const outside = join(await temporaryFolder(), "kim.json")
    await writeFile(outside, JSON.stringify({ version: 1, names: ["Kim"] }))
    await symlink(outside, join(root, ROLODEX, "kim.json"))
    await mkdir(join(root, ROLODEX, "lee.json"))
    const result = await find(file, "sam")
    expect(result).toMatchObject({ people: [], people_total: 0, broken_records_total: 3 })
    expect(result.broken_records).toEqual([
      {
        file: "rolodex/kim.json",
        problems: [{ kind: "unreadable", detail: "It is a link, which is not followed." }],
      },
      { file: "rolodex/lee.json", problems: [{ kind: "unreadable", detail: "It is a folder." }] },
      {
        file: "rolodex/sam.json",
        problems: [{ kind: "wrong_value", where: "time_zone", detail: "It is no time zone such as Asia/Tokyo." }],
      },
    ])
    expect((await find(file, "kim")).people).toEqual([])
    expect(namesOf(await list(file))).toEqual(["jane"])
  })

  test("is listed up to fifty broken records, with their number", async () => {
    const broken = Array.from({ length: 51 }, (_, at) => [`p${String(at).padStart(2, "0")}`, "{"])
    const { file } = await peopleDesk(Object.fromEntries(broken))
    const result = await list(file)
    expect(result.broken_records).toHaveLength(50)
    expect(result.broken_records_total).toBe(51)
  })

  test("is passed over where it starts with a dot, or is named as the trash or a system's file", async () => {
    const { file, root } = await peopleDesk({ jane: JANE })
    for (const path of [".git/config", ".trash/old.json", ".hidden.json", "Thumbs.db", ".DS_Store"]) {
      await putPerson(root, path, "x")
    }
    const result = await list(file)
    expect(namesOf(result)).toEqual(["jane"])
    expect(result).not.toHaveProperty("not_records")
    expect(result).not.toHaveProperty("broken_records")
  })

  test("is passed over where it has the name that the layout gives the trash", async () => {
    const { file, root } = await peopleDesk({ jane: JANE }, [], [], { trash: { folder: "bin" } })
    await putPerson(root, "BIN/old.json", "x")
    expect(await list(file)).not.toHaveProperty("not_records")
  })

  test.each(["notes.txt", "jane.JSON", "team/sam.json", "jane .json", "json"])(
    "is named by the folder where %s is no record",
    async (path) => {
      const { file, root } = await peopleDesk()
      await putPerson(root, path, "x")
      const result = await list(file)
      expect(result).toMatchObject({ people: [], not_records: ["rolodex"] })
      expect(result).not.toHaveProperty("broken_records")
    },
  )
})

describe("a folder of records", () => {
  test("that is not there holds nobody", async () => {
    const { file, root } = await peopleDesk()
    await rmdir(join(root, ROLODEX))
    expect(await list(file)).toEqual({ root, people: [], people_total: 0, left_out: [] })
  })

  test("that is a link is not entered", async () => {
    const { file, root } = await peopleDesk()
    const outside = await temporaryFolder()
    await writeFile(join(outside, "kim.json"), JSON.stringify({ version: 1, names: ["Kim"] }))
    await rmdir(join(root, ROLODEX))
    await symlink(outside, join(root, ROLODEX))
    expect(await find(file, "kim")).toMatchObject({ people: [], unread: ["rolodex"] })
  })

  test.skipIf(process.getuid?.() === 0)("that cannot be listed is named as unread", async () => {
    const { file, root } = await peopleDesk({ jane: JANE })
    await withMode(join(root, ROLODEX), 0o000, async () => {
      expect(await list(file)).toEqual({ root, people: [], people_total: 0, unread: ["rolodex"], left_out: [] })
    })
  })
})
