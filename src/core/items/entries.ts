import type { Dirent } from "node:fs"
import { lstat, readdir } from "node:fs/promises"
import { basename } from "node:path"
import { throwIfAborted } from "../abort"
import { isGone } from "../layout/folders"
import { compareNames } from "../layout/names"
import { hasReplacedBytes, isSystemFile } from "./walk"

/**
 * The entries of a folder by name, the system's files left out: none where the
 * folder is not there, `"unread"` where it is not to be entered, as a link or a
 * file, or cannot be listed.
 */
export async function readEntries(at: string, signal?: AbortSignal): Promise<Dirent[] | "unread"> {
  throwIfAborted(signal)
  try {
    if (!(await lstat(at)).isDirectory()) return "unread"
    const entries = await readdir(at, { withFileTypes: true })
    return entries
      .filter((entry) => !isSystemFile(entry.name, entry.isFile()))
      .sort((a, b) => compareNames(a.name, b.name))
  } catch (error) {
    return isGone(error) && !hasReplacedBytes(basename(at)) ? [] : "unread"
  }
}
