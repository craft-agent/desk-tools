import { lstat, readdir, readFile, readlink } from "node:fs/promises"
import { join } from "node:path"
import { openAs } from "../layout/desk.testing"
import { temporaryFolder } from "../layout/load.testing"
import type { Disk } from "../moves/disk"
import { cardDesk } from "../projects/known.testing"
import { clone } from "../repositories/clones.testing"
import type { ToolOptions } from "../tool"
import { orderLinks, type LinksArgs, type LinksOrder } from "./order"

/** The folder of the links on the desks of these tests. */
export const FOLDER = "repos"

type SetUp = {
  areas?: unknown[]
  /** What the layout says beside the folders for clones and of the links. */
  changes?: Record<string, unknown>
}

/**
 * A desk whose projects name these repositories, by `Area/Name`, and a folder
 * for clones beside it. A `null` record leaves the project without one.
 */
export async function linksDesk(
  records: Record<string, string[] | null> = { "Projects/Acme": ["github.com/acme"] },
  { areas = [{ name: "Projects" }], changes = {} }: SetUp = {},
) {
  const code = await temporaryFolder()
  const cards = Object.entries(records).flatMap(([path, repositories]) =>
    repositories === null ? [] : [[path, { repositories }] as const],
  )
  const desk = await cardDesk(areas, Object.keys(records), Object.fromEntries(cards), {
    clones: [code],
    clone_links: { folder: FOLDER },
    ...changes,
  })
  const folderOf = (project = "Projects/Acme") => join(desk.root, project, FOLDER)
  return { ...desk, code, folderOf }
}

/** A clone of `github.com/<repository>` at a path below `root`. */
export async function cloneOf(root: string, path: string, repository: string): Promise<string> {
  await clone(root, path, `[remote "origin"]\n\turl = https://github.com/${repository}.git\n`)
  return join(root, path)
}

type Run = { options?: ToolOptions; disk?: Disk; signal?: AbortSignal }

export async function order(
  file: string,
  args: LinksArgs = {},
  { options, disk, signal }: Run = {},
): Promise<LinksOrder> {
  return orderLinks(await openAs(file, options), args, { disk, signal })
}

/** What each name in a folder is: what its link says, `folder`, or the text of its file. */
export async function contents(dir: string): Promise<Record<string, string>> {
  const found: Record<string, string> = {}
  for (const name of (await readdir(dir)).sort()) {
    const at = join(dir, name)
    const stats = await lstat(at)
    if (stats.isSymbolicLink()) found[name] = `-> ${await readlink(at)}`
    else if (stats.isDirectory()) found[name] = "folder"
    else found[name] = await readFile(at, "utf8")
  }
  return found
}
