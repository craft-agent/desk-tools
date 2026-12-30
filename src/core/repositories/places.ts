import { realpath } from "node:fs/promises"
import { dirname } from "node:path"
import { folderReached } from "../layout/folders"

/** The ids of the folders that a path runs through, its own among them. */
async function idsAlong(path: string): Promise<string[]> {
  const parent = dirname(path)
  const before = parent === path ? [] : await idsAlong(parent)
  const id = await folderReached(path)
  return id === undefined ? before : [...before, id]
}

/**
 * The real path of a place for clones that a search may go into. `undefined`
 * where no folder is there, and where it is the desk, lies in it or holds it by
 * a link or a mount, told by the numbers of folders.
 */
export async function reachedPlace(path: string, root: string): Promise<string | undefined> {
  let real: string
  try {
    real = await realpath(path)
  } catch {
    return undefined
  }
  const id = await folderReached(real)
  const desk = await folderReached(root)
  if (id === undefined || desk === undefined) return undefined
  const meets = (await idsAlong(real)).includes(desk) || (await idsAlong(root)).includes(id)
  return meets ? undefined : real
}
