import { isToolError } from "../errors"
import type { ToolOptions } from "../tool"
import { listProjects, openDesk, type Desk } from "./desk"
import { INIT_COMMAND } from "./load.testing"

/** The desk as a caller with these settings opens it. */
export function openAs(file: string, settings: ToolOptions = {}): Promise<Desk> {
  return openDesk({ options: { layout_file: file, ...settings } }, INIT_COMMAND)
}

/** The names of the projects a caller is given, by area. */
export async function listed(desk: Desk): Promise<Record<string, string[]>> {
  const areas = await listProjects(desk)
  return Object.fromEntries(areas.map(({ area, projects }) => [area.name, projects.map(({ name }) => name)]))
}

/** What a caller is told when a call is refused. */
export async function refusal(call: Promise<unknown>): Promise<{ code: string; message: string; details: unknown }> {
  try {
    await call
  } catch (error) {
    if (!isToolError(error)) throw error
    return { code: error.code, message: error.message, details: error.details }
  }
  throw new Error("Expected a refusal")
}
