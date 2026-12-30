import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { refusal } from "../layout/desk.testing"
import { INIT_COMMAND } from "../layout/load.testing"
import { invoke, type ToolContext, type ToolOptions } from "../tool"
import { projectEnsureTool } from "./ensure"
import { cardDesk, CARDS } from "./known.testing"

export const tool = projectEnsureTool(INIT_COMMAND)

/** Whether the tests run as root, which no mode of a folder stops. */
export const ROOT = process.getuid?.() === 0

export const context = (file: string, options: ToolOptions = {}): ToolContext => ({
  cwd: "/",
  options: { layout_file: file, ...options },
})

const parsed = (args: Record<string, unknown>) => tool.input.strict().parse(args)

/** Calls the tool on the desk of a layout file, as an entry point does. */
export function ensure(
  file: string,
  args: Record<string, unknown>,
  options: ToolOptions = {},
): Promise<Record<string, any>> {
  return invoke(tool, args, context(file, options))
}

const gate = async (file: string, args: Record<string, unknown>, options: ToolOptions = {}) =>
  tool.gate!(parsed(args), context(file, options))

export const describeCall = async (file: string, args: Record<string, unknown>, options: ToolOptions = {}) =>
  tool.describe!(parsed(args), context(file, options))

/** Runs a call without the gate, as a run that a change overtook would. */
export const execute = async (file: string, args: Record<string, unknown>, ctx: ToolContext = context(file)) =>
  tool.execute(parsed(args), ctx) as Promise<Record<string, any>>

/** What the gate, the description and the run each tell of a call that all of them refuse. */
async function refusedBy(file: string, args: Record<string, unknown>, options: ToolOptions = {}) {
  return [
    await refusal(gate(file, args, options)),
    await refusal(describeCall(file, args, options)),
    await refusal(execute(file, args, context(file, options))),
  ]
}

/** The refusal of a call, which the gate, the description and the run give word for word. */
export async function refused(file: string, args: Record<string, unknown>, options: ToolOptions = {}) {
  const [first, ...others] = await refusedBy(file, args, options)
  for (const other of others) {
    if (JSON.stringify(other) !== JSON.stringify(first)) {
      throw new Error(`The refusals differ: ${JSON.stringify([first, ...others])}`)
    }
  }
  return first!
}

/** The record of a project of these tests, as it lies on the disk. */
export const cardText = (root: string, project: string) => readFile(join(root, CARDS, `${project}.json`), "utf8")

/** A form that requires two folders and the guide. */
const FORM = { kept: ["docs", "data"], required: ["docs", "data", "AGENTS.md"] }

/** A desk with one area of that form and a folder for records. */
export const formDesk = (folders: string[] = [], records: Record<string, object | string> = {}) =>
  cardDesk([{ name: "Projects", form: FORM }], ["Projects", ...folders], records)
