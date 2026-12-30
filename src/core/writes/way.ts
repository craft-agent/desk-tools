import { dirname, join, relative, sep } from "node:path"
import { folderAt } from "../layout/folders"
import { staleError } from "../moves/failures"

/** Every folder from the desk's root down to the one an item lies in, by its `folderId` as it was found. */
export type Way = readonly { at: string; id: string }[]

async function folderOn(at: string, path: string) {
  const id = await folderAt(at)
  if (id === undefined) throw staleError(path)
  return { at, id }
}

/** Goes on from the last folder of a way to what lies at `at`, below it. */
export async function wayOn(way: Way, at: string, path: string): Promise<Way> {
  const further = [...way]
  let folder = way.at(-1)!.at
  for (const name of relative(folder, dirname(at)).split(sep).filter(Boolean)) {
    folder = join(folder, name)
    further.push(await folderOn(folder, path))
  }
  return further
}

/** Finds the way to what lies at `at`. A part of it that is no folder of its own any more makes the call `stale`. */
export async function wayTo(root: string, at: string, path: string): Promise<Way> {
  return wayOn([await folderOn(root, path)], at, path)
}

/** Fails as `stale` where a folder on a way is not the one that was found, or is now a link. */
export async function requireWay(way: Way, path: string): Promise<void> {
  for (const { at, id } of way) {
    if ((await folderAt(at)) !== id) throw staleError(path)
  }
}

/** Fails as `stale` where the project that was found to be the caller's, by its `folderId`, is not the folder at `at`. */
export function requireProject(way: Way, at: string, project: string | undefined, path: string): void {
  if (project !== undefined && way.find((folder) => folder.at === at)?.id !== project) throw staleError(path)
}
