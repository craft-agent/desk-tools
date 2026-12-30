import { afterEach, describe, expect, test } from "bun:test"
import { removeTemporaryFolders } from "../core/layout/load.testing"
import { peopleDesk } from "../core/people/read.testing"
import { runCleanups } from "../mcp/testing"
import { REGISTERED, settingsEntries } from "./read.testing"

const TOOL = "desk_person_read"

afterEach(async () => {
  await runCleanups()
  await removeTemporaryFolders()
})

describe.each(Object.entries(REGISTERED))("desk_person_read in %s", (_name, registered) => {
  test("is off by default", async () => {
    expect(await registered(undefined)).not.toContain(TOOL)
  })

  test.each(["people", "all"])("is turned on by %s", async (toolsets) => {
    expect(await registered(toolsets)).toContain(TOOL)
  })
})

describe("the settings", () => {
  test.each(Object.entries(settingsEntries(TOOL, "people")))("reach desk_person_read as %s", async (_name, entry) => {
    const areas = [{ name: "Projects" }]
    const jane = { names: ["Jane Doe"], projects: [{ project: "Projects/Acme" }] }
    const { file } = await peopleDesk({ jane }, areas, ["Projects/Acme"])
    expect(await entry(file)).toMatchObject({
      people: [{ person: "jane", names: ["Jane Doe"] }],
      people_total: 1,
      left_out: ["Projects"],
    })
  })
})
