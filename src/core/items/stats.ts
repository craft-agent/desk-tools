import type { Stats } from "node:fs"
import { lstat } from "node:fs/promises"

/** What `lstat` says of a path, or `undefined` where it says nothing. */
export async function statsAt(path: string): Promise<Stats | undefined> {
  try {
    return await lstat(path)
  } catch {
    return undefined
  }
}
