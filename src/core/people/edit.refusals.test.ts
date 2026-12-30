import { afterEach, describe, expect, test } from "bun:test"
import { chmod } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders } from "../layout/load.testing"
import { ROOT } from "../projects/calls.testing"
import { CARD, editDesk, records, refused } from "./edit.testing"
import { ROLODEX } from "./read.testing"

afterEach(removeTemporaryFolders)

const DESIGN = { project: "Acme", roles: ["design"], note: "Decides." }

const REFUSED: [string, Record<string, unknown>, string][] = [
  [
    "gives and clears",
    { languages: ["ja"], clear: ["languages"] },
    "The call gives languages and clears it too. Do one of the two.",
  ],
  [
    "names an old value for nothing",
    { old_time_zone: "Asia/Tokyo" },
    "old_time_zone says what goes, and the call neither gives time_zone nor clears it.",
  ],
  ["adds a name twice", { add_names: ["JD", "jd"] }, '"jd" is added twice.'],
  ["takes a name out twice", { remove_names: ["Jane", "Jane"] }, '"Jane" is taken out twice.'],
  [
    "adds and takes out a name",
    { add_names: ["Jane"], remove_names: ["Jane"] },
    '"Jane" is both added and taken out. Leave it out of one of the two.',
  ],
  ["adds a handle twice", { add_handles: { github: ["jd", "@JD"] } }, '"@JD" is added twice.'],
  ["takes a handle out twice", { remove_handles: { github: ["janedoe", "janedoe"] } }, '"janedoe" is taken out twice.'],
  [
    "adds and takes out a handle",
    { add_handles: { github: ["janedoe"] }, remove_handles: { github: ["janedoe"] } },
    '"janedoe" is both added and taken out. Leave it out of one of the two.',
  ],
  ["adds a note twice", { add_notes: ["A.", "A."] }, '"A." is added twice.'],
  [
    "adds a project twice",
    { add_projects: [{ project: "Beta" }, { project: "beta" }] },
    '"Projects/Beta" is added twice.',
  ],
  [
    "takes a project out twice",
    { remove_projects: [DESIGN, { ...DESIGN, project: "Projects/Acme" }] },
    '"Projects/Acme" is taken out twice.',
  ],
  [
    "takes a project out and adds it as it is",
    { remove_projects: [DESIGN], add_projects: [DESIGN] },
    '"Projects/Acme" is both added and taken out with what the record says of it. Leave it out of both lists.',
  ],
  [
    "replaces languages unnamed",
    { languages: ["ja"] },
    "The call replaces languages. Name in old_languages what is there.",
  ],
  [
    "names the languages in another order",
    { clear: ["languages"], old_languages: ["ja", "en"] },
    "old_languages is not what the record has in languages. Look the person up and name what is there.",
  ],
  [
    "clears the time zone unnamed",
    { clear: ["time_zone"] },
    "The call replaces time_zone. Name in old_time_zone what is there.",
  ],
  [
    "takes a project out without its note",
    { remove_projects: [{ project: "Acme", roles: ["design"] }] },
    'The record says something else of "Projects/Acme" than remove_projects does. Name the roles and the note that it has there.',
  ],
  [
    "takes out a name that is not there",
    { remove_names: ["J"] },
    'The record has no name "J" to take out. Give one in remove_names as the record has it.',
  ],
  [
    "takes out a handle that is not there",
    { remove_handles: { gitlab: ["janedoe"] } },
    'The record has no handle "janedoe" for gitlab to take out. Give one in remove_handles as the record has it.',
  ],
  [
    "takes out a handle of a service that every object has",
    { remove_handles: { constructor: ["x"] } },
    'The record has no handle "x" for constructor to take out. Give one in remove_handles as the record has it.',
  ],
  [
    "takes out a note that is not there",
    { remove_notes: ["writes late."] },
    'The record has no note "writes late." to take out. Give one in remove_notes word for word.',
  ],
  [
    "takes out a project that is not there",
    { remove_projects: [{ project: "Beta" }] },
    'The record has no project "Beta" to take out. Give one in remove_projects as desk_person_read gives it.',
  ],
  [
    "adds a name that is there",
    { add_names: ["jane"] },
    '"jane" is there already, as "Jane". Take that one out in the same call to spell it another way.',
  ],
  [
    "adds a handle that is there, of whose spelling nothing is said",
    { add_handles: { github: ["github.com/JaneDoe"] } },
    '"github.com/JaneDoe" is there already for github. Take that handle out in the same call to spell it another way.',
  ],
  ["adds a note that is there", { add_notes: ["Writes late."] }, '"Writes late." is there already.'],
  [
    "adds a project that is there",
    { add_projects: [{ project: "Acme Garden Shop" }] },
    '"Projects/Acme" is there already. Take it out in the same call, with its roles and note, to change them.',
  ],
  [
    "takes out every name",
    { remove_names: ["Jane Doe", "Jane"] },
    "A record needs a name. Give another one in the same call.",
  ],
  [
    "gives what a record cannot hold",
    { add_notes: [" x"] },
    "A record cannot hold what the call gives. notes[2]: It has a space at either end.",
  ],
  ["changes nothing", { main_name: "Jane Doe", self: false }, 'The record of "jane-doe" says that already.'],
]

describe("a change that cannot be made", () => {
  test.each(REFUSED)("%s", async (_, args, message) => {
    const { root, file } = await editDesk()
    const before = await records(root)
    const told = await refused(file, { person: "jane-doe", ...args })
    expect([told.code, told.message]).toEqual(["invalid_argument", message])
    expect(await records(root)).toEqual(before)
  })

  test.each<[string, Record<string, unknown>, unknown]>([
    ["languages", { languages: ["ja"] }, ["en", "ja"]],
    ["time_zone", { time_zone: "Asia/Tokyo", old_time_zone: "Europe/Paris" }, "America/New_York"],
    ["projects", { remove_projects: [{ project: "Acme" }] }, [{ ...DESIGN, project: "Projects/Acme" }]],
  ])("says what is there of %s", async (field, args, old) => {
    const { file } = await editDesk()
    const told = await refused(file, { person: "jane-doe", ...args })
    expect(told.details).toEqual({ reason: "old_value", field, old })
  })

  test("meets a project that nobody has as every tool does", async () => {
    const { file } = await editDesk()
    const told = await refused(file, { person: "jane-doe", add_projects: [{ project: "Nobody" }] })
    expect(told).toMatchObject({ code: "not_found", details: { reason: "unknown_project" } })
  })

  test("gives more than a person can read in the prompt", async () => {
    const { file } = await editDesk()
    const add_notes = Array.from({ length: 10 }, (_, at) => `${at} ${"long ".repeat(60)}note`)
    const told = await refused(file, { person: "jane-doe", add_notes })
    expect(told).toMatchObject({ details: { reason: "too_many" } })
  })

  test("would make a record that is too large to be read", async () => {
    const { file } = await editDesk({ "jane-doe": { names: ["Jane Doe"], mine: "x".repeat(65_480) } })
    const told = await refused(file, { person: "jane-doe", add_names: ["JD"] })
    expect(told.message).toBe("A record cannot hold what the call gives. It is larger than 64 KiB.")
  })

  test.skipIf(ROOT)("may not write the folder of the records", async () => {
    const { root, file } = await editDesk()
    await chmod(join(root, ROLODEX), 0o500)
    const told = await refused(file, { person: "jane-doe", add_names: ["JD"] })
    await chmod(join(root, ROLODEX), 0o700)
    expect(told).toMatchObject({ code: "forbidden", details: { reason: "not_writable" } })
    expect(Object.keys(await records(root))).toContain(CARD.split("/")[1]!)
  })
})
