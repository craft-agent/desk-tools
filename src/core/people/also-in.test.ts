import { afterEach, describe, expect, test } from "bun:test"
import { removeTemporaryFolders } from "../layout/load.testing"
import { standsIn } from "./match"
import { putPerson } from "./read.testing"
import { letGo, versionDesk } from "./version.testing"

afterEach(removeTemporaryFolders)

const JANE = {
  names: ["Jane Doe", "Sam", "田中"],
  handles: { github: ["janedoe"], phone: ["+1 555 0100"], forum: ["jd"] },
}

const other = (more: object) => ({ names: ["Lee"], ...more })

/** What letting Jane go says of the other records. */
async function alsoIn(others: Record<string, object | string>, jane: object = JANE) {
  const { file } = await versionDesk({ jane, ...others })
  const { also_in, also_in_total } = await letGo(file, "jane")
  return { also_in, also_in_total }
}

const NONE = { also_in: undefined, also_in_total: undefined }

const NAMED = { note: true }

describe("the other records in which a person stands", () => {
  test.each([
    ["a handle of the person", { handles: { github: ["https://github.com/JaneDoe"] } }, { services: ["github"] }],
    ["a number under another service", { handles: { whatsapp: ["+15550100"] } }, { services: ["whatsapp"] }],
    [
      "several handles, by the services in their order",
      { handles: { whatsapp: ["+15550100"], x: ["jd"], phone: ["+1 (555) 0100"], github: ["janedoe", "JaneDoe"] } },
      { services: ["whatsapp", "phone", "github"] },
    ],
    ["a name in a note", { notes: ["Works with jane  doe on Fridays."] }, NAMED],
    ["a short name in a note", { notes: ["Ask Sam's team."] }, NAMED],
    ["a name in a note without spaces between words", { notes: ["資料は田中さんに送る。"] }, NAMED],
    ["a name beside a letter of such a script", { notes: ["Samさんに聞く"] }, NAMED],
    ["a name in the note of a project", { projects: [{ project: "Projects/Acme", note: "Ask Jane Doe." }] }, NAMED],
    ["a handle and a name", { handles: { forum: ["@jd"] }, notes: ["Sam"] }, { services: ["forum"], note: true }],
  ])("are those with %s", async (_, more, how) => {
    expect(await alsoIn({ lee: other(more) })).toEqual({ also_in: [{ person: "lee", ...how }], also_in_total: 1 })
  })

  test.each([
    ["a part of a word", { notes: ["It is the same.", "Samuel and Sam2 wrote."] }],
    ["the handle on another service", { handles: { gitlab: ["janedoe"] } }],
    ["a part of a handle", { handles: { github: ["jane"] } }],
    ["a part of a name", { notes: ["Jane was there."] }],
    ["a role", { projects: [{ project: "Projects/Acme", roles: ["Jane Doe"] }] }],
    ["the name as a name", { names: ["Sam"] }],
  ])("are not those with %s", async (_, more) => {
    expect(await alsoIn({ lee: other(more) })).toEqual(NONE)
  })

  test("are never the record itself, and none where its own names are in its notes", async () => {
    const jane = { ...JANE, notes: ["Jane Doe signs as Sam."], handles: { github: ["janedoe"] } }
    expect(await alsoIn({}, jane)).toEqual(NONE)
  })

  test("count no note of a project that is closed to the caller", async () => {
    const hidden = { project: "Vault/Merger", note: "Knows Jane Doe." }
    const acme = { project: "Projects/Acme", note: "Designs." }
    for (const projects of [[acme], [hidden, acme]]) {
      expect(await alsoIn({ lee: other({ projects }) })).toEqual(NONE)
    }
    const { file } = await versionDesk({ jane: JANE, lee: other({ projects: [hidden] }) })
    expect((await letGo(file, "jane", { clearance: "restricted" })).also_in).toEqual([{ person: "lee", note: true }])
  })

  test("are the first ones by name, with the number of all", async () => {
    const names = Array.from({ length: 52 }, (_, at) => `p${String(at).padStart(2, "0")}`)
    const others = Object.fromEntries([...names, "p0-b", "p0"].map((name) => [name, { names: [name], notes: ["Sam"] }]))
    const told = await alsoIn(others)
    expect(told.also_in_total).toBe(54)
    expect(told.also_in!.map(({ person }: { person: string }) => person)).toEqual(["p0", "p0-b", ...names.slice(0, 48)])
  })

  test("leave out a record that is broken, which is named beside them", async () => {
    const { root, file } = await versionDesk({ jane: JANE })
    await putPerson(root, "lee.json", '{"version": 1, "notes": ["Sam"]')
    const gone = await letGo(file, "jane")
    expect(Object.keys(gone)).not.toContain("also_in")
    expect(gone.broken_records.map(({ file }: { file: string }) => file)).toEqual(["rolodex/lee.json"])
    expect(gone.broken_records_total).toBe(1)
  })

  test("are not looked for where the record that goes is broken, which is not named among the broken", async () => {
    const { file } = await versionDesk({ jane: "{", lee: other({ notes: ["jane"] }) })
    const keys = Object.keys(await letGo(file, "jane"))
    expect(keys).not.toContain("also_in")
    expect(keys).not.toContain("broken_records")
    expect(keys).not.toContain("broken_records_total")
  })
})

test("a name of which nothing is compared stands in no text", () => {
  expect(standsIn("Sam", "\u200D")).toBe(false)
})
