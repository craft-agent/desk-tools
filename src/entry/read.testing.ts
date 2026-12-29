import { cli, json } from "../cli/testing"
import type { V2Context, V2Tool } from "../opencode/types"
import { createV2Setup } from "../opencode/v2"
import { PROJECT_PROFILE } from "./profile"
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
    async plugin(options: Record<string, unknown>) {
      const tools = new Map<string, V2Tool>()
      const ctx: V2Context = {
        options,
        session: { get: async () => ({ location: { directory: "/" } }) },
        permission: { assert: async () => {} },
        tool: { transform: async (callback) => callback({ add: (added) => tools.set(added.name, added) }) },
        skill: { transform: async () => {} },
      }
      await createV2Setup(PACKAGE_TOOLS, { env: {} })(ctx)
      const call = { sessionID: "ses_1", signal: new AbortController().signal }
      return (await tools.get(tool)!.execute(args, call)).output
    },
  }
}
