import { afterEach, describe, expect, test } from "bun:test"
import { refusal } from "../layout/desk.testing"
import { deskOf, removeTemporaryFolders } from "../layout/load.testing"
import { call, find, JANE, list, namesOf, peopleDesk, tool } from "./read.testing"

afterEach(removeTemporaryFolders)

const PEOPLE = { "jane-doe": JANE, me: { names: ["Alex Moss"], self: true, colour: "green" } }

const SHOWN = {
  person: "jane-doe",
  names: ["Jane Doe", "JD"],
  languages: ["en", "ja"],
  time_zone: "America/New_York",
  notes: ["Short messages."],
  services: ["github", "phone", "email"],
}

const HANDLES = { github: ["janedoe"], phone: ["+1 555 0100"], email: ["jane@acme.example"] }

test("is a read of the people toolset", () => {
  expect([tool.id, tool.toolset, tool.class]).toEqual(["desk_person_read", "people", "read"])
})

describe("find", () => {
  test("gives everything but the handles", async () => {
    const { file, root } = await peopleDesk(PEOPLE)
    expect(await find(file, "jane doe")).toEqual({
      root,
      people: [{ ...SHOWN, matched_by: "name", matched: "Jane Doe" }],
      people_total: 1,
      left_out: [],
    })
  })

  test.each<[string, string[], Record<string, string[]> | undefined]>([
    ["one service", ["email"], { email: HANDLES.email }],
    ["several", ["phone", "github"], { github: HANDLES.github, phone: HANDLES.phone }],
    ["a service in another case", [" EMail "], { email: HANDLES.email }],
    ["one that the person has and one not", ["telegram", "phone"], { phone: HANDLES.phone }],
    ["a service that the person has not", ["telegram"], undefined],
    ["a service with no handle there", ["x"], undefined],
    ["what every object has", ["constructor", "__proto__"], undefined],
  ])("gives for %s in contacts the handles there alone", async (_, contacts, handles) => {
    const { file } = await peopleDesk(PEOPLE)
    const [person] = (await find(file, "jane doe", { contacts })).people
    expect(person.handles).toEqual(handles)
    expect(person.services).toEqual(SHOWN.services)
  })

  test("says no services and gives no handles of a person who has none", async () => {
    const { file } = await peopleDesk(PEOPLE)
    const [person] = (await find(file, "alex moss", { contacts: ["email"] })).people
    expect(person).not.toHaveProperty("services")
    expect(person).not.toHaveProperty("handles")
  })

  test("names the others beside a whole match, and none where there is none", async () => {
    const { file } = await peopleDesk({ ...PEOPLE, jd: { names: ["Alex"] } })
    expect((await find(file, "alex")).others).toEqual(["Alex Moss"])
    expect(await find(file, "jane doe")).not.toHaveProperty("others")
    expect(await find(file, "mos")).not.toHaveProperty("others")
    expect(await list(file)).not.toHaveProperty("others")
  })

  test.each<[string, string, Record<string, unknown>]>([
    ["github", "@JaneDoe", {}],
    ["phone", "001 555 0100", {}],
    ["email", "mailto:Jane@acme.example", {}],
    ["github", "github.com/janedoe", { service: "github" }],
    ["phone", "15550100:2@s.whatsapp.net", { service: "WhatsApp" }],
  ])("tells the service and not the handle where a handle of %s matched", async (service, query, args) => {
    const { file } = await peopleDesk(PEOPLE)
    const result = await find(file, query, args)
    expect(result.people[0]).toMatchObject({ matched_by: "handle", matched: service })
    expect(JSON.stringify(result)).not.toMatch(/janedoe|555|acme\.example/i)
  })

  test("gives a handle elsewhere as a hint, without the handle", async () => {
    const { file } = await peopleDesk(PEOPLE)
    const result = await find(file, "janedoe", { service: "gitlab" })
    expect(result.people[0]).toMatchObject({ matched_by: "handle_elsewhere", matched: "github" })
    expect(JSON.stringify(result)).not.toMatch(/janedoe|555|acme\.example/i)
  })

  test("gives no handle anywhere without contacts, matched by a name, a file or a part", async () => {
    const { file } = await peopleDesk(PEOPLE)
    for (const query of ["JD", "jane-doe", "jan"]) {
      expect(JSON.stringify(await find(file, query))).not.toMatch(/janedoe|555|acme\.example/i)
    }
  })

  test("tells nothing that matched where the name of the file did", async () => {
    const { file } = await peopleDesk(PEOPLE)
    const [person] = (await find(file, "me")).people
    expect(person).toEqual({
      person: "me",
      matched_by: "file",
      names: ["Alex Moss"],
      self: true,
      other_keys: ["colour"],
    })
  })

  test("gives nobody for a name that is not recorded", async () => {
    const { file, root } = await peopleDesk(PEOPLE)
    expect(await find(file, "Sam")).toEqual({ root, people: [], people_total: 0, left_out: [] })
  })

  test("sorts by the first name and then by the file, and gives fifty", async () => {
    const many = Array.from({ length: 52 }, (_, at) => [`p${String(at).padStart(2, "0")}`, { names: ["Zed", "Kim"] }])
    const { file } = await peopleDesk({ ...Object.fromEntries(many), z: { names: ["Ann", "Kim"] } })
    const result = await find(file, "kim")
    expect(result.people_total).toBe(53)
    expect(result.people).toHaveLength(50)
    expect(namesOf(result).slice(0, 3)).toEqual(["z", "p00", "p01"])
    expect(result).not.toHaveProperty("cursor")
  })
})

describe("list", () => {
  test("gives the people by their first name, without how they were found and what is noted of them", async () => {
    const { file, root } = await peopleDesk(PEOPLE)
    const result = await list(file)
    expect(namesOf(result)).toEqual(["me", "jane-doe"])
    expect(result).toMatchObject({ root, people_total: 2, left_out: [] })
    const { notes: _, ...listed } = SHOWN
    expect(result.people[1]).toEqual(listed)
    expect((await list(file, { contacts: ["email"] })).people[1].handles).toEqual({ email: HANDLES.email })
    expect(JSON.stringify(result)).not.toMatch(/janedoe|555|acme\.example/i)
  })

  test("gives pages that follow each other, people of one name by their file", async () => {
    const { file } = await peopleDesk({ b: { names: ["Kim"] }, a: { names: ["Kim"] }, c: { names: ["Ann"] } })
    const first = await list(file, { limit: 2 })
    expect(namesOf(first)).toEqual(["c", "a"])
    expect(first.people_total).toBe(3)
    const next = await list(file, { limit: 2, cursor: first.cursor })
    expect(namesOf(next)).toEqual(["b"])
    expect(next).not.toHaveProperty("cursor")
  })

  test("takes a cursor of the same project alone", async () => {
    const { file } = await peopleDesk(PEOPLE, [{ name: "Projects" }], ["Projects/Acme"])
    const { cursor } = await list(file, { limit: 1 })
    expect(cursor).toBeString()
    const refused = await refusal(list(file, { cursor, project: "Acme" }))
    expect(refused).toMatchObject({ code: "invalid_argument" })
  })
})

describe("a call that is refused", () => {
  test.each<[string, Record<string, unknown>]>([
    ["find without a query", { method: "find" }],
    ["find with a project", { method: "find", query: "a", project: "Acme" }],
    ["find with a limit", { method: "find", query: "a", limit: 1 }],
    ["find with a cursor", { method: "find", query: "a", cursor: "x" }],
    ["list with a query", { method: "list", query: "a" }],
    ["list with a service", { method: "list", service: "github" }],
    ["contacts that names no service", { method: "list", contacts: [] }],
    ["contacts that is no list", { method: "list", contacts: true }],
  ])("is %s", async (_, args) => {
    const { file } = await peopleDesk(PEOPLE)
    expect(await refusal(call(file, args))).toMatchObject({ code: "invalid_argument" })
  })

  test.each<[string, Record<string, unknown>]>([
    ["find", { method: "find", query: "Jane" }],
    ["list", { method: "list", project: "Acme" }],
  ])("is %s on a desk whose layout names no folder", async (_, args) => {
    const { file } = await deskOf([], ["rolodex"])
    expect(await refusal(call(file, args))).toEqual({
      code: "invalid_argument",
      message: `The layout names no folder for the records of people. A person adds one, such as "people": { "folder": "<name>" }, and runs \`demo-cli init --layout-file ${file}\`.`,
      details: { reason: "no_people" },
    })
  })
})
