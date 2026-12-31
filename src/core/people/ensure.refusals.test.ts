import { afterEach, describe, expect, test } from "bun:test"
import { chmod, mkdir, rename, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { foldsCase, removeTemporaryFolders, withMode } from "../layout/load.testing"
import { ROOT } from "../projects/calls.testing"
import { ensureDesk, records, refused } from "./ensure.testing"
import { ROLODEX } from "./read.testing"

afterEach(removeTemporaryFolders)

const LEE = { person: "lee", names: ["Lee"] }

describe("a call that cannot record anybody", () => {
  test("is refused without a folder for the records, before its name is judged", async () => {
    const { file } = await ensureDesk({}, { people: undefined })
    const told = await refused(file, { person: ".x", names: [] })
    expect(told).toMatchObject({ code: "invalid_argument", details: { reason: "no_people" } })
  })

  test.each(["", ".lee", "a/b", "..", " lee", "lee\n", ".trash", "x".repeat(251)])(
    "gives a name that is none: %j",
    async (person) => {
      const { file } = await ensureDesk()
      const told = await refused(file, { person, names: [] })
      expect(told.code).toBe("invalid_argument")
      expect(told.message).toStartWith(`"${person}" is no name for a record`)
    },
  )

  test("gives the longest name that a record can have", async () => {
    const { file } = await ensureDesk()
    await expect(refused(file, { person: "x".repeat(250), names: ["Lee"] })).rejects.toThrow("Expected a refusal")
  })

  test.each([
    [{ names: [] }, "names: It holds no name."],
    [{ names: ["Lee"], languages: ["english"] }, "languages[0]: It is no language tag"],
    [{ names: ["Lee"], time_zone: "Nowhere" }, "time_zone: It is no time zone"],
    [{ names: ["Lee"], handles: { GitHub: ["lee"] } }, "handles: A service has a name of lowercase letters"],
    [{ names: ["Lee"], notes: ["a\nb"] }, "notes[0]: It has a line break"],
    [{ names: ["Lee"], projects: [{ project: "Nobody", roles: [" x "] }] }, "projects[0].roles[0]: It has a space"],
  ])("gives what a record cannot hold, told before any project is looked up: %j", async (fields, told) => {
    const { file } = await ensureDesk()
    const refusal = await refused(file, { person: "lee", ...fields })
    expect(refusal.message).toStartWith(`A record cannot hold what the call gives. ${told}`)
  })

  test("names a project that nobody has as every tool does", async () => {
    const { file } = await ensureDesk()
    const told = await refused(file, { ...LEE, projects: [{ project: "Nobody" }] })
    expect(told).toMatchObject({ code: "not_found", details: { reason: "unknown_project" } })
  })

  test("names one project twice, by two of its names", async () => {
    const { file } = await ensureDesk()
    const projects = [{ project: "Acme" }, { project: "Acme Garden Shop" }]
    const told = await refused(file, { ...LEE, projects })
    expect(told.message).toBe('"Projects/Acme" is given twice in projects. Give it once.')
  })

  test.each([
    [{ names: ["Lee", "L"] }],
    [{ names: ["Lee"], handles: { github: ["other"] } }],
    [{ names: ["Lee"], notes: ["More."] }],
    [{ names: ["Lee"], languages: ["ja"] }],
    [{ names: ["Lee"], projects: [{ project: "Acme" }] }],
    [{ names: ["Lee"], self: true }],
  ])("would change the record that is there: %j", async (fields) => {
    const { root, file } = await ensureDesk({ lee: { names: ["Lee"] } })
    const before = await records(root)
    const told = await refused(file, { person: "lee", ...fields })
    expect(told).toEqual({
      code: "invalid_argument",
      message: '"lee" is recorded already. Change it with desk_person_edit.',
      details: { reason: "recorded" },
    })
    expect(await records(root)).toEqual(before)
  })

  test("meets a record under another spelling where the volume takes the two for one file", async () => {
    const { root, file } = await ensureDesk({ lee: { names: ["Lee"] } })
    if (!(await foldsCase(root))) return
    const told = await refused(file, { person: "LEE", names: ["Sam"] })
    expect(told.message).toBe('"lee" is recorded already. Change it with desk_person_edit.')
  })

  test("meets a broken record, which it names", async () => {
    const { file } = await ensureDesk({ lee: '{"version":1' })
    const told = await refused(file, LEE)
    expect(told).toMatchObject({ code: "invalid_argument", details: { reason: "broken_record" } })
    expect(told.message).toBe(`The record of "lee" is broken. A person puts it right first: ${ROLODEX}/lee.json.`)
  })

  test.each([
    ["a folder", (at: string) => mkdir(at)],
    ["a link", (at: string) => symlink("elsewhere", at)],
  ])("meets %s at the place of the record", async (_, put) => {
    const { root, file } = await ensureDesk()
    await put(join(root, ROLODEX, "lee.json"))
    const told = await refused(file, LEE)
    expect(told).toMatchObject({ details: { reason: "taken" } })
    expect(told.message).toBe(
      `"${ROLODEX}/lee.json" is taken by something that is no record of "lee". A person moves it away first.`,
    )
  })

  test.each([
    ["a file", (at: string) => writeFile(at, "text")],
    ["a link", (at: string) => symlink("elsewhere", at)],
  ])("finds %s in place of the folder of the records", async (_, put) => {
    const { root, file } = await ensureDesk()
    await rename(join(root, ROLODEX), join(root, "elsewhere"))
    await put(join(root, ROLODEX))
    expect(await refused(file, LEE)).toMatchObject({ code: "forbidden", details: { reason: "out_of_reach" } })
  })

  test.skipIf(ROOT)("may not read the folder of the records", async () => {
    const { root, file } = await ensureDesk()
    await withMode(join(root, ROLODEX), 0o000, async () => {
      expect(await refused(file, LEE)).toMatchObject({ code: "forbidden", details: { reason: "unreadable" } })
    })
  })

  test.skipIf(ROOT)("may not write the folder of the records", async () => {
    const { root, file } = await ensureDesk()
    await chmod(join(root, ROLODEX), 0o500)
    const told = await refused(file, LEE)
    await chmod(join(root, ROLODEX), 0o700)
    expect(told).toMatchObject({ code: "forbidden", details: { reason: "not_writable" } })
  })

  test("gives more than a person can read in the prompt", async () => {
    const { file } = await ensureDesk()
    const notes = Array.from({ length: 10 }, (_, at) => `${at} ${"long ".repeat(60)}note`)
    const told = await refused(file, { ...LEE, notes })
    expect(told).toMatchObject({ details: { reason: "too_many" } })
    expect(told.message).toBe(
      'The record of "lee" is longer than a person can read in the prompt. Give fewer names, handles or notes.',
    )
  })
})
