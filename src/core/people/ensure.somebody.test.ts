import { afterEach, describe, expect, test } from "bun:test"
import { removeTemporaryFolders } from "../layout/load.testing"
import { describeCall, ensure, ensureDesk, recordText, records, refused } from "./ensure.testing"
import { ROLODEX } from "./read.testing"

afterEach(removeTemporaryFolders)

const ROE = {
  names: ["Jane Roe", "Jane"],
  handles: { telegram: ["@jane_d"], phone: ["+1 555 0100"], email: ["jane@acme.example"] },
}

const ASK =
  "Change that record where it is the same person, or say another_person: true where your person says that these are two."

const byHandle = (service: string) => `The handle that the call gives for ${service} is that of jane-roe already.`

describe("a name or a handle that somebody else has", () => {
  test.each([
    [{ names: ["jane"] }, '"jane" is a name of jane-roe already.'],
    [{ names: ["JANE  ROE"] }, '"JANE  ROE" is a name of jane-roe already.'],
    [{ names: ["J"], handles: { telegram: ["t.me/Jane_D"] } }, byHandle("telegram")],
    [{ names: ["J"], handles: { email: ["mailto:JANE@acme.example"] } }, byHandle("email")],
    [{ names: ["J"], handles: { whatsapp: ["15550100@s.whatsapp.net"] } }, byHandle("whatsapp")],
    [{ names: ["J"], handles: { signal: ["+1 (555) 0100"] } }, byHandle("signal")],
  ])("is refused: %j", async (fields, told) => {
    const { root, file } = await ensureDesk({ "jane-roe": ROE })
    const before = await records(root)
    expect(await refused(file, { person: "j", ...fields })).toEqual({
      code: "invalid_argument",
      message: `${told} ${ASK}`,
      details: { reason: "somebody_has_it", people: ["jane-roe"] },
    })
    expect(await records(root)).toEqual(before)
  })

  test("is no other where it is a handle of another service that goes by no number", async () => {
    const { file } = await ensureDesk({ "jane-roe": ROE })
    const result = await ensure(file, { person: "j", names: ["J"], handles: { github: ["jane_d"] } })
    expect(result.recorded).toBe(true)
  })

  test("is told once for each, with everybody who has it", async () => {
    const { file } = await ensureDesk({ "jane-roe": ROE, "jane-poe": { names: ["Jane"] } })
    const refusal = await refused(file, { person: "j", names: ["Jane", "jane"] })
    expect(refusal.message).toBe(`"jane" is a name of jane-poe, jane-roe already. ${ASK}`)
    expect(refusal.details).toEqual({ reason: "somebody_has_it", people: ["jane-poe", "jane-roe"] })
  })

  test("is recorded where the call says that these are two, with them in the prompt", async () => {
    const { root, file } = await ensureDesk({ "jane-roe": ROE })
    const call = { person: "j", names: ["Jane"], another_person: true }
    const described = await describeCall(file, call)
    expect(described.facts).toEqual([
      { label: "Name", value: "Jane" },
      { label: "Same name or handle", value: "jane-roe" },
    ])
    expect((await ensure(file, call)).recorded).toBe(true)
    expect(JSON.parse(await recordText(root, "j")).names).toEqual(["Jane"])
  })

  test("is not asked about where a record is broken, which the result and the prompt name", async () => {
    const { file } = await ensureDesk({ wart: '{"version":1' })
    const call = { person: "j", names: ["Jane"] }
    const described = await describeCall(file, call)
    expect(described.facts).toContainEqual({ label: "Broken records", value: `${ROLODEX}/wart.json` })
    const result = await ensure(file, call)
    expect(result.broken_records.map(({ file: broken }: { file: string }) => broken)).toEqual([`${ROLODEX}/wart.json`])
    expect([result.broken_records_total, result.recorded]).toEqual([1, true])
  })
})

describe("the record of your person", () => {
  test.each([{}, { another_person: true }])("is one alone, whatever else the call says: %j", async (more) => {
    const { file } = await ensureDesk({ me: { names: ["Sam"], self: true } })
    const refusal = await refused(file, { person: "lee", names: ["Lee"], self: true, ...more })
    expect(refusal.code).toBe("invalid_argument")
    expect(refusal.message).toBe('"me" is recorded as your person already.')
  })

  test("is told of only after somebody else is", async () => {
    const { file } = await ensureDesk({ me: { names: ["Sam"], self: true } })
    const refusal = await refused(file, { person: "lee", names: ["Sam"], self: true })
    expect(refusal.details).toMatchObject({ reason: "somebody_has_it" })
  })
})
