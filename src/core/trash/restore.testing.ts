import { lstat, readlink } from "node:fs/promises"
import { join, posix } from "node:path"
import { refusal } from "../layout/desk.testing"
import { INIT_COMMAND } from "../layout/load.testing"
import { invoke, type ToolOptions } from "../tool"
import { add, recordIn, type Extras } from "../writes/writes.testing"
import type { Asked } from "./entry"
import { trashRestoreTool } from "./restore"

export const tool = trashRestoreTool(INIT_COMMAND)

/** Calls the restore tool on the desk of a layout file, as an entry point does. */
export function bring(
  file: string,
  items: Asked[],
  options: ToolOptions = {},
  extras: Extras = {},
): Promise<Record<string, any>> {
  return invoke(tool, { items }, { cwd: "/", options: { layout_file: file, ...options }, ...extras })
}

export const refusedBack = (file: string, items: Asked[], options: ToolOptions = {}) =>
  refusal(bring(file, items, options))

/** What a call is told is wrong with each of its items, in the order of the call. */
export async function reasonsBack(file: string, items: Asked[], options: ToolOptions = {}): Promise<string[]> {
  const { details } = await refusedBack(file, items, options)
  const found = details as { refused?: { reason: string }[]; reason: string }
  return found.refused?.map(({ reason }) => reason) ?? [found.reason]
}

/** Where the entry says its item lay, from the desk's root, as a list of the trash gives it. */
export async function fromOf(root: string, entry: string): Promise<string> {
  const home = posix.dirname(posix.dirname(entry))
  return posix.join(home, String((await recordIn(root, entry)).from))
}

/** Lets items go and gives what brings each of them back. */
export async function letGo(file: string, paths: string[], options: ToolOptions = {}): Promise<Asked[]> {
  const { discarded } = await add(file, paths, options)
  return discarded.map(({ entry, path }: { entry: string; path: string }) => ({ entry, to: path }))
}

/** What has to be the same of an item after the way there and back. */
export async function stateOf(root: string, path: string) {
  const stats = await lstat(join(root, path))
  const { mode, mtimeMs, size, ino } = stats
  const target = stats.isSymbolicLink() ? await readlink(join(root, path)) : undefined
  // A link is made anew, so it has another number; a folder's size is the file system's own.
  return {
    mode: mode & 0o777,
    mtimeMs,
    ...(target === undefined ? { ino, ...(!stats.isDirectory() && { size }) } : { target }),
  }
}
