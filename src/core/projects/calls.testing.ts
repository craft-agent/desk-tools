import { refusal } from "../layout/desk.testing"
import { invoke, type ToolContext, type ToolOptions, type ToolSpec } from "../tool"

/** Whether the tests run as root, which no mode of a folder stops. */
export const ROOT = process.getuid?.() === 0

export const context = (file: string, options: ToolOptions = {}): ToolContext => ({
  cwd: "/",
  options: { layout_file: file, ...options },
})

/** The ways in which the tests call a write tool on the desk of a layout file. */
export function writeCalls(tool: ToolSpec) {
  const parsed = (args: Record<string, unknown>) => tool.input.strict().parse(args)

  /** As an entry point calls it. */
  function call(file: string, args: Record<string, unknown>, options: ToolOptions = {}): Promise<Record<string, any>> {
    return invoke(tool, args, context(file, options))
  }

  const gate = async (file: string, args: Record<string, unknown>, options: ToolOptions = {}) =>
    tool.gate!(parsed(args), context(file, options))

  const describeCall = async (file: string, args: Record<string, unknown>, options: ToolOptions = {}) =>
    tool.describe!(parsed(args), context(file, options))

  /** Runs a call without the gate, as a run that a change overtook would. */
  const execute = async (file: string, args: Record<string, unknown>, ctx: ToolContext = context(file)) =>
    tool.execute(parsed(args), ctx) as Promise<Record<string, any>>

  /** The refusal of a call, which the gate, the description and the run give word for word. */
  async function refused(file: string, args: Record<string, unknown>, options: ToolOptions = {}) {
    const first = await refusal(gate(file, args, options))
    const others = [
      await refusal(describeCall(file, args, options)),
      await refusal(execute(file, args, context(file, options))),
    ]
    for (const other of others) {
      if (JSON.stringify(other) !== JSON.stringify(first)) {
        throw new Error(`The refusals differ: ${JSON.stringify([first, ...others])}`)
      }
    }
    return first
  }

  return { call, describeCall, execute, refused }
}
