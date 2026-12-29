import { lstat, readdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { INIT_COMMAND } from "../layout/load.testing"
import { layoutReadTool } from "../layout/read"
import { invoke, type ToolOptions } from "../tool"

export const tool = layoutReadTool(INIT_COMMAND)

/** A form with one folder that every project has to have. */
export const FORM = { kept: ["docs", "data"], required: ["docs"], other: ["README.md"] }

/** A form that names nothing, against which every entry is unknown. */
export const BARE_FORM = { kept: [] }

export function check(file: string, args: Record<string, unknown> = {}, options: ToolOptions = {}): Promise<any> {
  return invoke(tool, { method: "check", ...args }, { cwd: "/", options: { layout_file: file, ...options } })
}

export async function writeFiles(root: string, files: Record<string, string | Buffer>): Promise<void> {
  for (const [path, content] of Object.entries(files)) await writeFile(join(root, path), content)
}

/** Every entry below a folder with its size and the times it changed, links not followed. */
export async function snapshot(root: string, path = "."): Promise<string[]> {
  const stats = await lstat(join(root, path))
  const own = `${path} ${stats.mode} ${stats.size} ${stats.mtimeMs} ${stats.ctimeMs}`
  if (!stats.isDirectory()) return [own]
  const names = (await readdir(join(root, path))).sort()
  const inside = await Promise.all(names.map((name) => snapshot(root, join(path, name))))
  return [own, ...inside.flat()]
}

/** What the check says of one place, `undefined` where it has nothing to put right. */
export function placeOf(result: { places: { path: string }[] }, path: string): any {
  return result.places.find((place) => place.path === path)
}
