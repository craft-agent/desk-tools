import { cli, json } from "../cli/testing"
import type { PluginOptions } from "../opencode/types"
import { nativeTool } from "./native.testing"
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
    async plugin(options: PluginOptions) {
      return (await nativeTool(tool, options)).run(args)
    },
  }
}
