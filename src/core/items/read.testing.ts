import { writeFile } from "node:fs/promises"
import { join } from "node:path"
import { makeFolders } from "../layout/load.testing"
import { invoke, type ToolOptions, type ToolSpec } from "../tool"

/** The calls of a read tool on the desk of a layout file, as an entry point makes them. */
export function readCalls(tool: ToolSpec) {
  const call = (file: string, args: Record<string, unknown>, options: ToolOptions = {}): Promise<Record<string, any>> =>
    invoke(tool, args, { cwd: "/", options: { layout_file: file, ...options } })
  return {
    call,
    list: (file: string, args: Record<string, unknown> = {}, options: ToolOptions = {}) =>
      call(file, { method: "list", ...args }, options),
    view: (file: string, path: string, args: Record<string, unknown> = {}, options: ToolOptions = {}) =>
      call(file, { method: "view", path, ...args }, options),
  }
}

/** A folder of the form of what git keeps a repository in. */
export async function gitForm(root: string, path: string): Promise<void> {
  await makeFolders(root, `${path}/objects`, `${path}/refs/heads`)
  await writeFile(join(root, path, "HEAD"), "x")
}
