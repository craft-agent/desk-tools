import { afterEach, describe, expect, test } from "bun:test"
import { rm } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders } from "../layout/load.testing"
import { modeOf } from "../projects/tree.testing"
import { context } from "../projects/calls.testing"
import { describeCall, ensure, ensureDesk, execute, FULL, FULL_TEXT, records, recordText, tool } from "./ensure.testing"
import { find, namesOf, ROLODEX } from "./read.testing"

afterEach(removeTemporaryFolders)

const RECORDED = {
  person: "jane-doe",
  names: ["Jane Doe", "Jane"],
  self: true,
  languages: ["en", "ja"],
  time_zone: "America/New_York",
  notes: ["Prefers short messages."],
  projects: [
    { project: "Projects/Acme", name: "Acme Garden Shop", roles: ["design"], note: "Decides on what customers see." },
  ],
  services: ["github", "phone"],
}

describe("a new record", () => {
  test("is written whole, with the project by its path, and answered without a handle", async () => {
    const { root, file } = await ensureDesk()
    const result = await ensure(file, FULL)
    expect(result).toEqual({ root, person: RECORDED, recorded: true, left_out: ["Vault"] })
    expect(await recordText(root, "jane-doe")).toBe(FULL_TEXT)
    expect(await modeOf(root, `${ROLODEX}/jane-doe.json`)).toBe(0o600)
  })

  test("holds what was given alone, and no self where nobody said it", async () => {
    const { root, file } = await ensureDesk()
    await ensure(file, { person: "lee", names: ["Lee"] })
    expect(await recordText(root, "lee")).toBe('{\n  "version": 1,\n  "names": [\n    "Lee"\n  ]\n}\n')
  })

  test("makes the folder of the records for its owner alone, and says so", async () => {
    const { root, file } = await ensureDesk()
    await rm(join(root, ROLODEX), { recursive: true })
    const result = await ensure(file, { person: "lee", names: ["Lee"] })
    expect(result.made).toEqual([ROLODEX])
    expect([await modeOf(root, ROLODEX), await modeOf(root, `${ROLODEX}/.trash`)]).toEqual([0o700, 0o700])
  })

  test.each([
    "Jane Doe",
    "jane",
    "janedoe",
    "https://github.com/JaneDoe",
    "+15550100",
    "15550100@s.whatsapp.net",
    "jane-doe",
  ])("is found right away by %s", async (query) => {
    const { file } = await ensureDesk()
    await ensure(file, FULL)
    expect(namesOf(await find(file, query))).toEqual(["jane-doe"])
  })

  test("says what it will write before it does", async () => {
    const { root, file } = await ensureDesk()
    const described = await describeCall(file, FULL)
    expect(described.headline).toEqual({ text: "About to record {person}", values: { person: "jane-doe" } })
    expect(described.facts).toEqual([{ label: "Name", value: "Jane Doe" }])
    expect(described.text).toEqual({ label: "Record", body: FULL_TEXT })
    expect(await records(root)).toEqual({})
  })

  test("is measured as one person, with whether the call says that there are two", async () => {
    const { file } = await ensureDesk()
    const measured = (args: Record<string, unknown>) => tool.measure!(tool.input.strict().parse(args), context(file))
    expect(await measured(FULL)).toEqual({ people: 1, another_person: false })
    expect(await measured({ ...FULL, another_person: true })).toEqual({ people: 1, another_person: true })
  })
})

describe("a second call", () => {
  const SAID = {
    person: "jane-doe",
    names: ["jane", "JANE DOE"],
    handles: { github: ["https://github.com/janedoe"], phone: ["0015550100"] },
    notes: FULL.notes,
    projects: [{ ...FULL.projects[0]!, project: "Projects/Acme" }],
    self: true,
  }

  test.each([FULL, SAID, { person: "jane-doe", names: ["Jane", "Jane Doe"] }])(
    "that says what the record says writes nothing: %j",
    async (args) => {
      const { root, file } = await ensureDesk()
      await ensure(file, FULL)
      const before = await records(root)
      const result = await ensure(file, args)
      expect(result).toEqual({ root, person: RECORDED, recorded: false, left_out: ["Vault"] })
      expect(await records(root)).toEqual(before)
    },
  )

  test("says in its prompt that the record is there, without its text", async () => {
    const { file } = await ensureDesk()
    await ensure(file, FULL)
    const described = await describeCall(file, { person: "jane-doe", names: ["JD", "Jane", "Jane Doe"] }).catch(
      (error) => error.message,
    )
    expect(described).toBe('"jane-doe" is recorded already. Change it with desk_person_edit.')
    const same = await describeCall(file, { person: "jane-doe", names: ["Jane", "Jane Doe"] })
    expect(same.headline).toEqual({ text: "{person} is recorded already", values: { person: "jane-doe" } })
    expect([same.facts, same.text]).toEqual([[{ label: "Name", value: "Jane Doe" }], undefined])
  })
})

describe("a record that changes between the prompt and the run", () => {
  const CALL = { person: "lee", names: ["Lee"] }

  test("is stale where the same one was written meanwhile", async () => {
    const { root, file } = await ensureDesk()
    const described = await describeCall(file, CALL)
    await ensure(file, CALL)
    const before = await records(root)
    const run = execute(file, CALL, { ...context(file), described })
    await expect(run).rejects.toMatchObject({ code: "stale" })
    expect(await records(root)).toEqual(before)
  })

  test("is written by one of two calls at once, and the other writes nothing", async () => {
    const { root, file } = await ensureDesk()
    const calls = ["Lee", "Sam"].map((name) => ({ person: "lee", names: [name] }))
    const approved = await Promise.all(calls.map((call) => describeCall(file, call)))
    const runs = await Promise.allSettled(
      calls.map((call, at) => execute(file, call, { ...context(file), described: approved[at] })),
    )
    expect(runs.map((run) => run.status).sort()).toEqual(["fulfilled", "rejected"])
    const names = JSON.parse(await recordText(root, "lee")).names
    expect([["Lee"], ["Sam"]]).toContainEqual(names)
    expect(Object.keys(await records(root)).filter((path) => path.startsWith(".new-"))).toEqual([])
  })
})
