import { afterEach, describe, expect, test } from "bun:test"
import { cli, json } from "../cli/testing"
import { deskOf, removeTemporaryFolders } from "../core/layout/load.testing"
import type { V2Context, V2Tool } from "../opencode/types"
import { createV2Setup } from "../opencode/v2"
import { PROJECT_PROFILE } from "./profile"
import { PACKAGE_TOOLS } from "./tools"

const TOOL = "desk_draft_read"
const ARGS = { method: "list" }
const DAYS = 30

afterEach(removeTemporaryFolders)

async function commandLine(flags: string[], env: Record<string, string>) {
  const run = await cli(["run", TOOL, "--cwd", "/", ...flags], JSON.stringify(ARGS), {
    specs: PACKAGE_TOOLS,
    profile: PROJECT_PROFILE,
    env,
  })
  return json(run).result
}

async function plugin(options: Record<string, unknown>) {
  const tools = new Map<string, V2Tool>()
  const ctx: V2Context = {
    options,
    session: { get: async () => ({ location: { directory: "/" } }) },
    permission: { assert: async () => {} },
    tool: { transform: async (callback) => callback({ add: (tool) => tools.set(tool.name, tool) }) },
    skill: { transform: async () => {} },
  }
  await createV2Setup(PACKAGE_TOOLS, { env: {} })(ctx)
  const call = { sessionID: "ses_1", signal: new AbortController().signal }
  return (await tools.get(TOOL)!.execute(ARGS, call)).output
}

const ENTRIES: Record<string, (file: string) => Promise<unknown>> = {
  "a flag": (file) => commandLine(["--layout-file", file, "--draft-idle-days", String(DAYS)], {}),
  "a variable": (file) => commandLine([], { DESK_TOOLS_LAYOUT_FILE: file, DESK_TOOLS_DRAFT_IDLE_DAYS: String(DAYS) }),
  "a plugin option": (file) => plugin({ layout_file: file, draft_idle_days: DAYS }),
}

describe("draft_idle_days", () => {
  test.each(Object.entries(ENTRIES))("reaches desk_draft_read as %s", async (_name, entry) => {
    const { file } = await deskOf([], ["drafts/20260401-job"])
    expect(await entry(file)).toMatchObject({ idle_after_days: DAYS, totals: { drafts: 1, idle: 0 } })
  })
})
