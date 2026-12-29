import { readdir } from "node:fs/promises"
import { join } from "node:path"
import { INIT_COMMAND } from "../layout/load.testing"
import { invoke, type ToolOptions } from "../tool"
import { draftEnsureTool } from "./ensure"
import { draftFolderName, localDay } from "./name"

export const tool = draftEnsureTool(INIT_COMMAND)

/** The drafts folder of the project `Acme`, from the desk's root. */
export const DRAFTS = "Projects/Acme/drafts"

/** Whether the tests run as root, which no mode of a folder stops. */
export const ROOT = process.getuid?.() === 0

export const context = (file: string, options: ToolOptions = {}) => ({
  cwd: "/",
  options: { layout_file: file, ...options },
})

/** Calls the tool on the desk of a layout file, as an entry point does. */
export function ensure(
  file: string,
  args: Record<string, unknown>,
  options: ToolOptions = {},
): Promise<Record<string, any>> {
  return invoke(tool, args, context(file, options))
}

/** The name of the folder a job started today gets. */
export const todays = (job: string): string => draftFolderName(localDay(new Date()), job)

/** The names in a folder of the desk, none where it is not there. */
export async function namesIn(root: string, path: string): Promise<string[]> {
  return (await readdir(join(root, path)).catch(() => [])).sort()
}
