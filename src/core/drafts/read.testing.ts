import { mkdir, utimes, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { READ_LIMITS } from "../items/walk"
import { deskOf, INIT_COMMAND } from "../layout/load.testing"
import { invoke, type ToolOptions } from "../tool"
import { draftReadTool } from "./read"

export const tool = draftReadTool(INIT_COMMAND)

export const HIDDEN = "Secret Prospect"

/** Calls the tool on the desk of a layout file, as an entry point does. */
export function call(
  file: string,
  args: Record<string, unknown>,
  options: ToolOptions = {},
): Promise<Record<string, any>> {
  return invoke(tool, args, { cwd: "/", options: { layout_file: file, ...options } })
}

export const list = (file: string, args: Record<string, unknown> = {}, options: ToolOptions = {}) =>
  call(file, { method: "list", ...args }, options)

export const view = (file: string, path: string, args: Record<string, unknown> = {}, options: ToolOptions = {}) =>
  call(file, { method: "view", path, ...args }, options)

export const pathsOf = (result: Record<string, any>): string[] => result.drafts.map(({ path }: any) => path)

/**
 * Sets the time of what is at a path to so many days and an hour before `now`,
 * in seconds; a folder's after what it holds was made.
 */
export async function age(root: string, path: string, days: number, now = Date.now() / 1000): Promise<void> {
  const time = now - days * 24 * 60 * 60 - 60 * 60
  await utimes(join(root, path), time, time)
}

/** A file of so many bytes that changed so many days ago, with the folders on the way. */
export async function put(root: string, path: string, bytes: number, days = 0): Promise<void> {
  await mkdir(dirname(join(root, path)), { recursive: true })
  await writeFile(join(root, path), "x".repeat(bytes))
  await age(root, path, days)
}

/** Runs `check` while a read may look at no more than so many entries. */
export async function withEntryLimit(entries: number, check: () => Promise<void>): Promise<void> {
  const limit = READ_LIMITS.entries
  READ_LIMITS.entries = entries
  try {
    await check()
  } finally {
    READ_LIMITS.entries = limit
  }
}

/** The projects `Acme` and `Ledger`, a hidden one in the same area, and `Garden` in another. */
export function draftsDesk(folders: string[] = []) {
  const areas = [{ name: "Projects", projects: [{ name: HIDDEN, audience: "restricted" }] }, { name: "Home" }]
  const projects = ["Projects/Acme", "Projects/Ledger", `Projects/${HIDDEN}`, "Home/Garden"]
  return deskOf(areas, [...projects, ...folders])
}
