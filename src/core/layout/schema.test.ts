import { afterEach, describe, expect, test } from "bun:test"
import { layoutFile, placesOf, readyLayout, removeTemporaryFolders, smallest, temporaryFolder } from "./load.testing"
import { layoutFileSchema } from "./schema"

const SCHEMA = "https://example.com/layout.schema.json"

afterEach(removeTemporaryFolders)

describe("$schema in the layout file", () => {
  test("is taken at the top, and stays first in what the schema gives", async () => {
    const root = await temporaryFolder()
    const content = { ...smallest(root), $schema: SCHEMA }
    expect((await readyLayout(await layoutFile(content))).root).toBe(root)
    expect(Object.keys(layoutFileSchema.parse(content))[0]).toBe("$schema")
  })

  test("has to be a text", async () => {
    const file = await layoutFile(smallest(await temporaryFolder(), { $schema: 1 }))
    expect(await placesOf(file)).toEqual(["wrong_value $schema"])
  })

  test("is an unknown key anywhere else", async () => {
    const areas = [{ name: "Projects", $schema: SCHEMA }]
    const file = await layoutFile(smallest(await temporaryFolder(), { areas }))
    expect(await placesOf(file)).toEqual(["unknown_key areas[0].$schema"])
  })
})
