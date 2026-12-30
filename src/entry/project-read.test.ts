import { afterEach, describe, expect, test } from "bun:test"
import { cardDesk } from "../core/projects/known.testing"
import { removeTemporaryFolders } from "../core/layout/load.testing"
import { runCleanups } from "../mcp/testing"
import { REGISTERED, settingsEntries } from "./read.testing"

const TOOL = "desk_project_read"

afterEach(async () => {
  await runCleanups()
  await removeTemporaryFolders()
})

describe.each(Object.entries(REGISTERED))("desk_project_read in %s", (_name, registered) => {
  test("is off by default", async () => {
    expect(await registered(undefined)).not.toContain(TOOL)
  })

  test("is turned on by all", async () => {
    expect(await registered("all")).toContain(TOOL)
  })
})

describe("the settings", () => {
  test.each(Object.entries(settingsEntries(TOOL, "projects")))(
    "reach desk_project_read as %s",
    async (_name, entry) => {
      const areas = [{ name: "Projects", projects: [{ name: "Acme", audience: "public" }] }]
      const { file } = await cardDesk(areas, ["Projects/Acme", "Projects/Ledger"])
      expect(await entry(file)).toMatchObject({ projects: [{ path: "Projects/Acme" }], projects_total: 1 })
    },
  )
})
