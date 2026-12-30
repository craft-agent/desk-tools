import { afterEach, describe, expect, test } from "bun:test"
import { writeFile } from "node:fs/promises"
import { join } from "node:path"
import { layoutFile, placesOf, removeTemporaryFolders, smallest, temporaryFolder } from "./layout/load.testing"
import { readPersonFile } from "./people/record"
import { readRecordFile } from "./projects/record"

afterEach(removeTemporaryFolders)

/** Longer than every limit of a list, so that a limit held against it would be told as well. */
const LONG = "a".repeat(1000)

async function problemsOf(read: typeof readRecordFile | typeof readPersonFile, content: object) {
  const file = join(await temporaryFolder(), "Acme.json")
  await writeFile(file, JSON.stringify({ version: 1, ...content }))
  const reading = await read(file)
  return reading.state === "broken" ? reading.problems.map(({ where }) => where) : reading.state
}

describe("a text where a list is to be is told once", () => {
  test.each(["names", "links", "repositories"])("in a project's record as %s", async (key) => {
    expect(await problemsOf(readRecordFile, { [key]: LONG })).toEqual([key])
  })

  test.each<[string, object, string]>([
    ["names", { names: LONG }, "names"],
    ["no names at all", { names: "" }, "names"],
    ["notes", { names: ["Jane"], notes: LONG }, "notes"],
    ["projects", { names: ["Jane"], projects: LONG }, "projects"],
    ["roles", { names: ["Jane"], projects: [{ project: "Projects/Acme", roles: LONG }] }, "projects[0].roles"],
    ["handles of a service", { names: ["Jane"], handles: { github: LONG } }, "handles.github"],
  ])("in a person's record as %s", async (_, content, where) => {
    expect(await problemsOf(readPersonFile, content)).toEqual([where])
  })

  test("in the layout as clones", async () => {
    const file = await layoutFile(smallest(await temporaryFolder(), { clones: LONG }))
    expect(await placesOf(file)).toEqual(["wrong_value clones"])
  })
})
