import { isAbsolute } from "node:path"
import { ToolError } from "../errors"
import type { ToolContext } from "../tool"
import { loadLayout, type Layout, type LayoutReading } from "./load"
import { publicProblems, publicSummary } from "./problems"

/** The flag that names the layout file. */
export const LAYOUT_FILE_FLAG = "--layout-file"

/** A path that a shell reads as one word without quotes. */
const SHELL_SAFE = /^[A-Za-z0-9_/.,:=@%+-]+$/

/** A text as one word of a command that a person pastes into a shell. */
export function shellWord(text: string): string {
  // zsh reads a word that starts with "=" as the path of a program.
  const isPlain = SHELL_SAFE.test(text) && !text.startsWith("=")
  return isPlain ? text : `'${text.replaceAll("'", `'\\''`)}'`
}

/**
 * The command for one layout file, as a person pastes it into a shell. The
 * file is always named: the shell may not have the settings of the harness.
 */
export function layoutCommand(initCommand: string, file: string): string {
  return `${initCommand} ${LAYOUT_FILE_FLAG} ${shellWord(file)}`
}

/**
 * The refusal a caller gets. It holds no detail, no place in the file and no
 * underlying error, since each can name a project the caller must not know of.
 */
function layoutError(
  reading: Exclude<LayoutReading, { state: "ready" }>,
  file: string,
  initCommand: string,
): ToolError {
  const command = layoutCommand(initCommand, file)
  if (reading.state === "missing") {
    return new ToolError(
      "layout_error",
      `There is no layout at ${file}, so there is no desk to work on. A person makes one with \`${command}\`.`,
      { details: { reason: reading.state } },
    )
  }
  if (reading.state === "unreadable") {
    return new ToolError(
      "layout_error",
      `The layout at ${file} cannot be read. A person sees why with \`${command} --check\`.`,
      { details: { reason: reading.state } },
    )
  }
  const problems = publicProblems(reading.problems)
  return new ToolError(
    "layout_error",
    `The layout at ${file} is not valid: ${publicSummary(problems)}. A person sees all of it with \`${command} --check\`.`,
    { details: { reason: reading.state, problems } },
  )
}

/**
 * The layout a tool works by, read on every call. `initCommand` is the command
 * that makes a layout, as a person types it; a refusal names it.
 */
export async function requireLayout(
  ctx: Pick<ToolContext, "options" | "signal">,
  initCommand: string,
): Promise<Layout> {
  const file = ctx.options?.layout_file
  if (typeof file !== "string" || !isAbsolute(file)) {
    throw new ToolError("internal_error", "The call holds no absolute path in layout_file; the entry point sets it.")
  }
  const reading = await loadLayout(file, ctx.signal)
  if (reading.state === "ready") return reading.layout
  throw layoutError(reading, file, initCommand)
}
