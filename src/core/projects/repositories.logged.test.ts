import { afterEach, expect, test } from "bun:test"
import { readdir, readFile } from "node:fs/promises"
import { join } from "node:path"
import { addGrant } from "../grant/store"
import { removeTemporaryFolders, temporaryFolder } from "../layout/load.testing"
import { invoke } from "../tool"
import { context } from "./calls.testing"
import { tool as editTool } from "./edit.testing"
import { tool as ensureTool } from "./ensure.testing"
import { cardDesk } from "./known.testing"

afterEach(removeTemporaryFolders)

const GIVEN = "https://jane:hunter2@github.com/acme/shop.git"

test.each([
  [ensureTool, { area: "Projects", name: "Beta", repositories: [GIVEN] }],
  [editTool, { project: "Acme", add_repositories: [GIVEN] }],
])("a granted call logs no password of an address: $id", async (tool, args) => {
  const { file } = await cardDesk([{ name: "Projects" }], ["Projects/Acme"], { "Projects/Acme": {} })
  const grants = { dir: await temporaryFolder(), key: Buffer.alloc(32, 7) }
  await addGrant(grants, {
    id: "g1",
    tool: tool.id,
    targets: ["*"],
    bounds: {},
    rate: null,
    created_at: "2026-05-31T12:00:00Z",
    expires_at: "2026-06-30T12:00:00Z",
    reason: "setup",
  })
  const now = () => new Date("2026-06-01T12:00:00Z")
  await invoke(tool, args, { ...context(file), grants: { unattended: true, now, ...grants } })
  const names = await readdir(grants.dir)
  const kept = await Promise.all(names.map((name) => readFile(join(grants.dir, name), "utf8")))
  expect(kept.join("\n")).toContain(`"tool":"${tool.id}"`)
  expect(kept.join("\n")).not.toMatch(/jane|hunter2/)
})
