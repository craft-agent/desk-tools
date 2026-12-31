import { afterEach, describe, expect, test } from "bun:test"
import { removeTemporaryFolders } from "../layout/load.testing"
import { call, list, namesOf, peopleDesk } from "./read.testing"

afterEach(removeTemporaryFolders)

const AREAS = [{ name: "Projects" }]

const FOLDERS = ["Projects/Acme", "Projects/Beta"]

const OWN = { self: true, handles: { github: ["janedoe"] }, time_zone: "Asia/Tokyo" }

/** A desk with somebody else and, unless `nobody`, your person, who works on `Acme`. */
const ownDesk = (nobody = false, more: Record<string, object> = {}) => {
  const own = { names: ["Jane Doe"], ...OWN, projects: [{ project: "Projects/Acme" }] }
  const lee = { names: ["Lee"], projects: [{ project: "Projects/Beta" }] }
  return peopleDesk({ lee, ...(!nobody && { jane: own }), ...more }, AREAS, FOLDERS)
}

describe("the list of your person alone", () => {
  test("gives that record, with the handles of the services that contacts names", async () => {
    const { file } = await ownDesk()
    const result = await list(file, { self: true, contacts: ["github"] })
    expect([namesOf(result), result.people_total]).toEqual([["jane"], 1])
    expect(result.people[0]).toMatchObject({
      names: ["Jane Doe"],
      self: true,
      time_zone: "Asia/Tokyo",
      handles: { github: ["janedoe"] },
    })
  })

  test("holds together with a project", async () => {
    const { file } = await ownDesk()
    expect(namesOf(await list(file, { self: true, project: "Acme" }))).toEqual(["jane"])
    expect(namesOf(await list(file, { self: true, project: "Beta" }))).toEqual([])
  })

  test("is empty where no record is marked so", async () => {
    const { file } = await ownDesk(true)
    const result = await list(file, { self: true })
    expect([result.people, result.people_total]).toEqual([[], 0])
  })

  test("has its own cursor", async () => {
    const { file } = await ownDesk(false, { kim: { names: ["Kim"], self: true } })
    const first = await list(file, { self: true, limit: 1 })
    expect(namesOf(await list(file, { self: true, limit: 1, cursor: first.cursor }))).toEqual(["kim"])
    await expect(list(file, { limit: 1, cursor: first.cursor })).rejects.toMatchObject({ code: "invalid_argument" })
  })

  test.each([
    [{ method: "find", query: "Lee", self: true }, 'Method find takes no "self".'],
    [{ method: "discarded", self: true }, 'Method discarded takes no "self".'],
  ])("is no part of %j", async (args, words) => {
    const { file } = await ownDesk()
    await expect(call(file, args)).rejects.toThrow(words)
  })
})
