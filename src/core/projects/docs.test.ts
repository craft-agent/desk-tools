import { afterEach, expect, test } from "bun:test"
import { readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders, temporaryFolder } from "../layout/load.testing"
import { RECORD_PROBLEM_KINDS } from "../records/problems"
import { linkSchema, readRecordFile, recordSchema } from "./record"

const PAGE = new URL("../../../docs/records.md", import.meta.url)

afterEach(removeTemporaryFolders)

/** What stands in the first column of the table under a heading. */
async function firstColumn(heading: string): Promise<string[]> {
  const [, section] = (await readFile(PAGE, "utf8")).split(`## ${heading}`)
  return [...section!.split("\n## ")[0]!.matchAll(/^\| `([^`]+)`/gm)].map(([, value]) => value!)
}

test("the example of the format's page is a record that says what it shows", async () => {
  const example = /```json\n(\{\n {2}"version"[\s\S]*?)\n```/.exec(await readFile(PAGE, "utf8"))?.[1]
  const file = join(await temporaryFolder(), "Acme.json")
  await writeFile(file, example!)
  expect(await readRecordFile(file)).toEqual({
    state: "there",
    record: {
      names: ["Acme Garden Shop", "AGS"],
      summary: "The website and the shop of Acme, a maker of garden tools.",
      status: "active",
      organization: "Acme Holdings",
      links: [{ title: "The shop", url: "https://shop.acme.example/" }, { url: "https://status.acme.example/" }],
      otherKeys: [],
    },
  })
})

test("the format's page lists the keys that the schema has", async () => {
  const ofLinks = Object.keys(linkSchema.shape).map((key) => `links[].${key}`)
  expect((await firstColumn("The keys")).sort()).toEqual([...Object.keys(recordSchema.shape), ...ofLinks].sort())
})

test("the format's page lists every kind of problem that a record can have", async () => {
  expect((await firstColumn("When a record is broken")).sort()).toEqual([...RECORD_PROBLEM_KINDS].sort())
})
