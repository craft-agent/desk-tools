import { cli, json } from "../cli/testing"
import { connect } from "../mcp/testing"
import type { PluginOptions, V2Context } from "../opencode/types"
import { createV1Server } from "../opencode/v1"
import { createV2Setup } from "../opencode/v2"
import { nativeTool } from "./native.testing"
import { PROJECT_PROFILE } from "./profile"
import { parseSettings } from "./settings"
import { PACKAGE_TOOLS } from "./tools"

/** One `list` call of a read tool through the entry points that take settings. */
export function listThroughEntries(tool: string) {
  const args = { method: "list" }
  return {
    async commandLine(flags: string[], env: Record<string, string>) {
      const run = await cli(["run", tool, "--cwd", "/", ...flags], JSON.stringify(args), {
        specs: PACKAGE_TOOLS,
        profile: PROJECT_PROFILE,
        env,
      })
      return json(run).result
    },
    async plugin(options: PluginOptions) {
      return (await nativeTool(tool, options)).run(args)
    },
  }
}

/** Each way a setting reaches a `list` call of a tool whose toolset has to be turned on, with a public clearance. */
export function settingsEntries(tool: string, toolset: string): Record<string, (file: string) => Promise<unknown>> {
  const { commandLine, plugin } = listThroughEntries(tool)
  return {
    "a flag": (file) => commandLine(["--layout-file", file, "--toolsets", toolset, "--clearance", "public"], {}),
    "a variable": (file) =>
      commandLine([], {
        DESK_TOOLS_LAYOUT_FILE: file,
        DESK_TOOLS_TOOLSETS: toolset,
        DESK_TOOLS_CLEARANCE: "public",
      }),
    "a plugin option": (file) => plugin({ layout_file: file, toolsets: [toolset], clearance: "public" }),
  }
}

/** A setting of toolsets as a plugin option takes it: `all`, or a list of names. */
const asOption = (toolsets: string | undefined): PluginOptions => {
  if (toolsets === undefined) return {}
  return { toolsets: toolsets === "all" ? toolsets : [toolsets] }
}

/** The tools that each entry point registers with a setting of one toolset, `all` or none. */
export const REGISTERED: Record<string, (toolsets: string | undefined) => Promise<string[]>> = {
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
    return Object.keys((await createV1Server(PACKAGE_TOOLS, { env: {} })({}, asOption(toolsets))).tool)
  },
  "the OpenCode V2 plugin": async (toolsets) => {
    const names: string[] = []
    const ctx: V2Context = {
      options: asOption(toolsets),
      session: { get: async () => ({ location: { directory: "/" } }) },
      permission: { assert: async () => {} },
      tool: { transform: async (callback) => callback({ add: (tool) => names.push(tool.name) }) },
      skill: { transform: async () => {} },
    }
    await createV2Setup(PACKAGE_TOOLS, { env: {} })(ctx)
    return names
  },
}
