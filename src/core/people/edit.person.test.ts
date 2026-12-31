import { afterEach, describe, expect, test } from "bun:test"
import { removeTemporaryFolders } from "../layout/load.testing"
import { describeCall, edit, editDesk, refused } from "./edit.testing"
import { ROLODEX } from "./read.testing"

afterEach(removeTemporaryFolders)

const PEOPLE = {
  jean: { names: ["Jean Roe", "Jay"], handles: { github: ["jroe"], whatsapp: ["+1 555 0142"] } },
  "jean-poe": { names: ["Jean Poe", "Jay"] },
}

describe("the person that a change means", () => {
  test.each(["jean", "JEAN", "Jean Roe", "jean  roe"])("is found by %s", async (person) => {
    const { file } = await editDesk(PEOPLE)
    expect((await edit(file, { person, add_names: ["J"] })).person.person).toBe("jean")
  })

  test("is not one of several who have the name", async () => {
    const { file } = await editDesk(PEOPLE)
    const told = await refused(file, { person: "Jay", add_names: ["J"] })
    expect(told).toEqual({
      code: "invalid_argument",
      message: '"Jay" is the name of several people: jean-poe, jean. Give one of these in person.',
      details: { reason: "ambiguous", people: ["jean-poe", "jean"] },
    })
  })

  test.each(["Roe", "jroe", "+15550142", "Nobody"])("is nobody by %s", async (person) => {
    const { file } = await editDesk(PEOPLE)
    expect(await refused(file, { person, add_names: ["J"] })).toEqual({
      code: "not_found",
      message: `Nobody is recorded as "${person}". Look the person up with desk_person_read.`,
      details: { reason: "unknown_person" },
    })
  })

  test("can stand in a record that is broken, which the refusal names", async () => {
    const { file } = await editDesk({ wart: '{"version":1' })
    const told = await refused(file, { person: "Nobody", add_names: ["J"] })
    expect(told.details).toEqual({ reason: "unknown_person", broken_records: [`${ROLODEX}/wart.json`] })
    expect(await refused(file, { person: "wart", add_names: ["J"] })).toMatchObject({
      message: `The record of "wart" is broken. A person puts it right first: ${ROLODEX}/wart.json.`,
      details: { reason: "broken_record" },
    })
  })
})

describe("a change that brings what somebody else has", () => {
  const ASK =
    "Change that record where it is the same person, or say another_person: true where your person says that these are two."

  test.each([
    [{ add_names: ["jay"] }, '"jay" is a name of jean-poe already.'],
    [{ main_name: "Jean Poe" }, '"Jean Poe" is a name of jean-poe already.'],
  ])("is refused with them: %j", async (args, told) => {
    const { file } = await editDesk({ lee: { names: ["Lee"] }, "jean-poe": PEOPLE["jean-poe"] })
    const refusal = await refused(file, { person: "lee", ...args })
    expect([refusal.message, refusal.details]).toEqual([
      `${told} ${ASK}`,
      { reason: "somebody_has_it", people: ["jean-poe"] },
    ])
  })

  test("is refused for a number on another service, and said so where the call allows it", async () => {
    const { file } = await editDesk({ lee: { names: ["Lee"] }, ...PEOPLE })
    const call = { person: "lee", add_handles: { phone: ["+1 555 0142"] } }
    expect((await refused(file, call)).message).toBe(
      `The handle that the call gives for phone is that of jean already. ${ASK}`,
    )
    const described = await describeCall(file, { ...call, another_person: true })
    expect(described.facts).toContainEqual({ label: "Same name or handle", value: "jean" })
    expect((await edit(file, { ...call, another_person: true })).changed).toEqual(["handles"])
  })

  test.each([
    { main_name: "Jay" },
    { remove_names: ["Jay"], add_names: ["JAY"] },
    { add_handles: { phone: ["0015550142"] } },
    { add_notes: ["Short."] },
  ])("is nothing that the record had already: %j", async (args) => {
    const { file } = await editDesk(PEOPLE)
    expect((await edit(file, { person: "jean", ...args })).person.person).toBe("jean")
  })

  test("names the broken records only where it brings a name or a handle", async () => {
    const { file } = await editDesk({ lee: { names: ["Lee"] }, wart: '{"version":1' })
    const brought = await describeCall(file, { person: "lee", add_names: ["L"] })
    const other = await describeCall(file, { person: "lee", add_notes: ["Short."] })
    expect(brought.facts).toContainEqual({ label: "Broken records", value: `${ROLODEX}/wart.json` })
    expect(other.facts.map(({ label }) => label)).toEqual(["Name", "Fields"])
    expect((await edit(file, { person: "lee", add_notes: ["Short."] })).broken_records_total).toBe(1)
  })

  test.each([{}, { another_person: true }])("does not make a second person your own: %j", async (more) => {
    const { file } = await editDesk({ lee: { names: ["Lee"] }, me: { names: ["Sam"], self: true } })
    expect((await refused(file, { person: "lee", self: true, ...more })).message).toBe(
      '"me" is recorded as your person already.',
    )
  })

  test("leaves the record of your person to be changed, and to be let go of as yours", async () => {
    const { file } = await editDesk({ me: { names: ["Sam"], self: true } })
    expect((await edit(file, { person: "me", self: false })).person).not.toHaveProperty("self")
  })
})
