import { afterEach, describe, expect, test } from "bun:test"
import { symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { cli, json } from "../cli/testing"
import { deskOf, removeTemporaryFolders, temporaryFolder } from "../core/layout/load.testing"
import { call, connect, runCleanups, textOf } from "../mcp/testing"
import type { PluginOptions, V1ToolContext, V2Context, V2Tool } from "../opencode/types"
import { createV1Server } from "../opencode/v1"
import { createV2Setup } from "../opencode/v2"
import { PROJECT_PROFILE } from "./profile"
import { parseSettings } from "./settings"
import { PACKAGE_TOOLS } from "./tools"

const TOOL = "desk_layout_read"
const ARGS = { method: "view" }

/** What one call through an entry point gave: its result, or the refusal as `<code>: <message>`. */
type Answer = { result: unknown } | { refused: string }

type Entry = (file: string, clearance: string | undefined) => Promise<Answer>

const refused = ({ code, message }: { code: string; message: string }): Answer => ({ refused: `${code}: ${message}` })

const pluginOptions = (file: string, clearance: string | undefined): PluginOptions => ({
  layout_file: file,
  ...(clearance !== undefined && { clearance }),
})

async function commandLine(flags: string[], env: Record<string, string>): Promise<Answer> {
  const run = await cli(["run", TOOL, "--cwd", "/", ...flags], JSON.stringify(ARGS), {
    specs: PACKAGE_TOOLS,
    profile: PROJECT_PROFILE,
    env,
  })
  const { result, error } = json(run)
  return error === undefined ? { result } : refused(error)
}

const variables = (file: string, clearance: string | undefined): Record<string, string> => ({
  DESK_TOOLS_LAYOUT_FILE: file,
  ...(clearance !== undefined && { DESK_TOOLS_CLEARANCE: clearance }),
})

const ENTRIES: Record<string, Entry> = {
  "the MCP server": async (file, clearance) => {
    const settings = parseSettings([], variables(file, clearance))
    const { client } = await connect(PACKAGE_TOOLS, settings, {}, { toolsets: PROJECT_PROFILE.toolsets })
    const response = await call(client, TOOL, ARGS)
    return response.isError ? refused(JSON.parse(textOf(response)).error) : { result: response.structuredContent }
  },
  "the command line with variables": (file, clearance) => commandLine([], variables(file, clearance)),
  "the command line with flags": (file, clearance) =>
    commandLine(["--layout-file", file, ...(clearance === undefined ? [] : ["--clearance", clearance])], {}),
  "the OpenCode V1 plugin": async (file, clearance) => {
    const { tool } = await createV1Server(PACKAGE_TOOLS, { env: {} })({}, pluginOptions(file, clearance))
    const context: V1ToolContext = {
      directory: "/",
      worktree: "/",
      abort: new AbortController().signal,
      ask: async () => {},
    }
    try {
      return { result: JSON.parse(await tool[TOOL]!.execute(ARGS, context)) }
    } catch (error) {
      return { refused: (error as Error).message }
    }
  },
  "the OpenCode V2 plugin": async (file, clearance) => {
    const tools = new Map<string, V2Tool>()
    const ctx: V2Context = {
      options: pluginOptions(file, clearance),
      session: { get: async () => ({ location: { directory: "/" } }) },
      permission: { assert: async () => {} },
      tool: { transform: async (callback) => callback({ add: (tool) => tools.set(tool.name, tool) }) },
      skill: { transform: async () => {} },
    }
    await createV2Setup(PACKAGE_TOOLS, { env: {} })(ctx)
    try {
      const call = { sessionID: "ses_1", signal: new AbortController().signal }
      return { result: (await tools.get(TOOL)!.execute(ARGS, call)).output }
    } catch (error) {
      return { refused: (error as Error).message }
    }
  },
}

afterEach(async () => {
  await runCleanups()
  await removeTemporaryFolders()
})

/** A public, an unmarked and a restricted project; the public one's guide is a link to the restricted one's. */
async function sharedDesk() {
  const projects = [
    { name: "Acme", audience: "public" },
    { name: "Secret", audience: "restricted" },
  ]
  const desk = await deskOf([{ name: "Projects", projects }], ["Projects/Acme", "Projects/Ledger", "Projects/Secret"])
  const hidden = join(desk.root, "Projects", "Secret", "AGENTS.md")
  await writeFile(hidden, "Do the work.\n")
  await symlink(hidden, join(desk.root, "Projects", "Acme", "AGENTS.md"))
  return desk
}

const ACME = ["Acme", "public", "refused"] as const
const LEDGER = ["Ledger", "private", "none"] as const

function expected(root: string, projects: (typeof ACME | typeof LEDGER)[], left_out: string[]) {
  return {
    root,
    guide_file: "AGENTS.md",
    guide: "none",
    drafts: { folder: "drafts", audience: "private" },
    inbox: { folder: "inbox", audience: "private" },
    trash: { folder: ".trash" },
    areas: [
      {
        name: "Projects",
        audience: "private",
        guide: "none",
        form: { kept: [], required: [], other: [], free: true },
        projects: projects.map(([name, audience, guide]) => ({ path: `Projects/${name}`, audience, guide })),
      },
    ],
    left_out,
  }
}

describe.each(Object.entries(ENTRIES))("desk_layout_read through %s", (_name, entry) => {
  test("shows what the default clearance sees", async () => {
    const { root, file } = await sharedDesk()
    expect(await entry(file, undefined)).toStrictEqual({ result: expected(root, [ACME, LEDGER], ["Projects"]) })
  })

  test("shows less with the clearance public", async () => {
    const { root, file } = await sharedDesk()
    const left_out = ["Projects", "inbox", "drafts"]
    expect(await entry(file, "public")).toStrictEqual({ result: expected(root, [ACME], left_out) })
  })

  test("names the command that makes a layout where none is", async () => {
    const file = join(await temporaryFolder(), "layout.json")
    const answer = await entry(file, undefined)
    expect(answer).toHaveProperty("refused", expect.stringContaining("layout_error: There is no layout at"))
    const command = `npx -y -p @craftsamo/desk-tools desk-tools-cli init --layout-file ${file}`
    expect(answer).toHaveProperty("refused", expect.stringContaining(command))
  })
})
