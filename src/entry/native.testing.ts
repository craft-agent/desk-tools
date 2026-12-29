import type { PluginOptions, V2Context, V2PermissionRequest, V2Tool } from "../opencode/types"
import { createV2Setup } from "../opencode/v2"
import { ALL_TRANSLATIONS } from "../words"
import { PACKAGE_TOOLS } from "./tools"

/** A tool of the native plugin, called as its harness does; `onAsked` runs as the person's answer arrives. */
export async function nativeTool(name: string, options: PluginOptions, onAsked: () => void = () => {}) {
  const tools = new Map<string, V2Tool>()
  const asked: V2PermissionRequest[] = []
  const ctx: V2Context = {
    options,
    session: { get: async () => ({ location: { directory: "/" } }) },
    permission: {
      assert: async (request) => {
        asked.push(request)
        onAsked()
      },
    },
    tool: { transform: async (callback) => callback({ add: (tool) => tools.set(tool.name, tool) }) },
    skill: { transform: async () => {} },
  }
  await createV2Setup(PACKAGE_TOOLS, { env: {}, translations: ALL_TRANSLATIONS })(ctx)
  const call = { sessionID: "ses_1", signal: new AbortController().signal }
  const run = async (args: Record<string, unknown>) => (await tools.get(name)!.execute(args, call)).output
  return { asked, run }
}
