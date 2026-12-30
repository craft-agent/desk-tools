import { afterEach, expect, test } from "bun:test"
import { readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders, temporaryFolder } from "../layout/load.testing"
import { MATCH_KINDS } from "./match"
import { personProjectSchema, personSchema, readPersonFile } from "./record"

const PAGE = new URL("../../../docs/people.md", import.meta.url)

afterEach(removeTemporaryFolders)

/** What stands in the first column of the table under a heading. */
async function firstColumn(heading: string): Promise<string[]> {
  const [, section] = (await readFile(PAGE, "utf8")).split(`## ${heading}`)
  return [...section!.split("\n## ")[0]!.matchAll(/^\| `([^`]+)`/gm)].map(([, value]) => value!)
}

test("the example of the format's page is a record that says what it shows", async () => {
  const example = /```json\n(\{\n {2}"version"[\s\S]*?)\n```/.exec(await readFile(PAGE, "utf8"))?.[1]
  const file = join(await temporaryFolder(), "jane-doe.json")
  await writeFile(file, example!)
  expect(await readPersonFile(file)).toEqual({
    state: "there",
    record: {
      names: ["Jane Doe", "Jane", "JD"],
      self: false,
      handles: {
        github: ["janedoe"],
        telegram: ["@jane_d"],
        email: ["jane@acme.example"],
        phone: ["+1 555 0100"],
      },
      languages: ["en", "ja"],
      timeZone: "America/New_York",
      notes: ["Prefers a short message with the question first."],
      projects: [
        {
          project: "Projects/Acme",
          roles: ["design"],
          note: "Decides on everything that customers see.",
          otherKeys: [],
        },
      ],
      otherKeys: [],
    },
  })
})

test("the format's page tells every way of matching, in their order", async () => {
  const blocks = (await readFile(PAGE, "utf8")).split("\n\n")
  const tables = blocks.filter((block) => block.startsWith("| `matched_by`"))
  expect(tables).toHaveLength(2)
  const kinds = tables.flatMap((table) => [...table.matchAll(/^\| `([^`]+)` /gm)].slice(1).map(([, kind]) => kind!))
  expect(kinds).toEqual([...MATCH_KINDS])
})

test("the format's page lists the keys that the schema has", async () => {
  const ofProjects = Object.keys(personProjectSchema.shape).map((key) => `projects[].${key}`)
  expect((await firstColumn("The keys")).sort()).toEqual([...Object.keys(personSchema.shape), ...ofProjects].sort())
})
