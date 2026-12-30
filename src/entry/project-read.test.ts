import { afterEach, describe, expect, test } from "bun:test"
import { cli, json } from "../cli/testing"
import { cardDesk } from "../core/projects/known.testing"
import { removeTemporaryFolders } from "../core/layout/load.testing"
import { connect, runCleanups } from "../mcp/testing"
import type { PluginOptions, V2Context } from "../opencode/types"
import { createV1Server } from "../opencode/v1"
import { createV2Setup } from "../opencode/v2"
import { PROJECT_PROFILE } from "./profile"
import { listThroughEntries } from "./read.testing"
import { parseSettings } from "./settings"
import { PACKAGE_TOOLS } from "./tools"

const TOOL = "desk_project_read"

afterEach(async () => {
  await runCleanups()
  await removeTemporaryFolders()
})

const { commandLine, plugin } = listThroughEntries(TOOL)

const ENTRIES: Record<string, (file: string) => Promise<unknown>> = {
  "a flag": (file) => commandLine(["--layout-file", file, "--toolsets", "projects", "--clearance", "public"], {}),
  "a variable": (file) =>
    commandLine([], {
      DESK_TOOLS_LAYOUT_FILE: file,
      DESK_TOOLS_TOOLSETS: "projects",
      DESK_TOOLS_CLEARANCE: "public",
    }),
  "a plugin option": (file) => plugin({ layout_file: file, toolsets: ["projects"], clearance: "public" }),
}

/** The tools that each entry point registers with a setting of toolsets. */
const REGISTERED: Record<string, (toolsets: string | undefined) => Promise<string[]>> = {
  "the command line": async (toolsets) => {
    const flags = toolsets === undefined ? [] : ["--toolsets", toolsets]
    const run = await cli(["list", ...flags], "", { specs: PACKAGE_TOOLS, profile: PROJECT_PROFILE })
    return json(run).map(({ id }: { id: string }) => id)
  },
  "the MCP server": async (toolsets) => {
    const settings = parseSettings([], toolsets === undefined ? {} : { DESK_TOOLS_TOOLSETS: toolsets })
    const { client } = await connect(PACKAGE_TOOLS, settings, {}, { toolsets: PROJECT_PROFILE.toolsets })
    return (await client.listTools()).tools.map(({ name }) => name)
  },
  "the OpenCode V1 plugin": async (toolsets) => {
    const options: PluginOptions = toolsets === undefined ? {} : { toolsets }
    return Object.keys((await createV1Server(PACKAGE_TOOLS, { env: {} })({}, options)).tool)
  },
  "the OpenCode V2 plugin": async (toolsets) => {
    const names: string[] = []
    const ctx: V2Context = {
      options: toolsets === undefined ? {} : { toolsets },
      session: { get: async () => ({ location: { directory: "/" } }) },
      permission: { assert: async () => {} },
      tool: { transform: async (callback) => callback({ add: (tool) => names.push(tool.name) }) },
      skill: { transform: async () => {} },
    }
    await createV2Setup(PACKAGE_TOOLS, { env: {} })(ctx)
    return names
  },
}

describe.each(Object.entries(REGISTERED))("desk_project_read in %s", (_name, registered) => {
  test("is off by default", async () => {
    expect(await registered(undefined)).not.toContain(TOOL)
  })

  test("is turned on by all", async () => {
    expect(await registered("all")).toContain(TOOL)
  })
})

describe("the settings", () => {
  test.each(Object.entries(ENTRIES))("reach desk_project_read as %s", async (_name, entry) => {
    const areas = [{ name: "Projects", projects: [{ name: "Acme", audience: "public" }] }]
    const { file } = await cardDesk(areas, ["Projects/Acme", "Projects/Ledger"])
    expect(await entry(file)).toMatchObject({ projects: [{ path: "Projects/Acme" }], projects_total: 1 })
  })
})
