import { lstat, readdir } from "node:fs/promises"
import { isAbsolute, join } from "node:path"
import { throwIfAborted } from "../abort"
import { ToolError } from "../errors"
import { isSystemFile } from "../items/walk"
import { findProject, listProjects, type AreaProjects, type Desk, type Project } from "../layout/desk"
import { isGone } from "../layout/folders"
import { compareNames, nameKey } from "../layout/names"
import { readDraftName, type DraftName } from "./name"

/** `path` is from the desk's root, `at` on the disk; `project` is the project's path, `null` at the root. */
export type DraftsFolder = { path: string; at: string; project: string | null }

/** One entry of a drafts folder; `draft` is what its name says, if it has the form of one. */
export type DraftEntry = DraftsFolder & { name: string; draft: DraftName | undefined }

/** One project's drafts, or those at the root alone; neither is all the caller sees. */
export type DraftScope = { project?: string; rootOnly?: boolean }

const NOT_A_PART: ReadonlySet<string> = new Set(["", ".", ".."])

function rootDrafts({ layout }: Desk): DraftsFolder {
  const { root, folders } = layout
  return { path: folders.drafts, at: join(root, folders.drafts), project: null }
}

function projectDrafts({ layout }: Desk, { path, dir }: Project): DraftsFolder {
  const { drafts } = layout.folders
  return { path: `${path}/${drafts}`, at: join(dir, drafts), project: path }
}

/** The drafts folders a call is about, and the areas that were listed to find them. */
export async function draftsFolders(
  desk: Desk,
  { project, rootOnly }: DraftScope,
  signal?: AbortSignal,
): Promise<{ folders: DraftsFolder[]; areas: AreaProjects[] }> {
  if (project !== undefined) {
    return { folders: [projectDrafts(desk, await findProject(desk, project, signal))], areas: [] }
  }
  const root = desk.sight.drafts ? [rootDrafts(desk)] : []
  if (rootOnly) return { folders: root, areas: [] }
  const areas = await listProjects(desk, signal)
  const ofProjects = areas.flatMap(({ projects }) => projects.map((found) => projectDrafts(desk, found)))
  return { folders: [...root, ...ofProjects], areas }
}

function entryOf(folder: DraftsFolder, name: string): DraftEntry {
  const { path, at, project } = folder
  return { path: `${path}/${name}`, at: join(at, name), project, name, draft: readDraftName(name) }
}

/** The other paths a draft is known by: the desk's root as the layout's file gives it can reach it through a link. */
export function draftSpellings({ layout }: Desk, { path }: DraftEntry): string[] {
  return layout.givenRoot === layout.root ? [] : [join(layout.givenRoot, path)]
}

/**
 * The entries of one drafts folder, none where it is not there, or `"unread"`
 * where it is not to be entered, as a link or a file, or cannot be listed.
 */
export async function draftEntries(folder: DraftsFolder, signal?: AbortSignal): Promise<DraftEntry[] | "unread"> {
  throwIfAborted(signal)
  try {
    if (!(await lstat(folder.at)).isDirectory()) return "unread"
    const entries = await readdir(folder.at, { withFileTypes: true })
    return entries
      .filter((entry) => !isSystemFile(entry.name, entry.isFile()))
      .sort((a, b) => compareNames(a.name, b.name))
      .map((entry) => entryOf(folder, entry.name))
  } catch (error) {
    return isGone(error) ? [] : "unread"
  }
}

/**
 * The name of an entry as the disk spells it, since a volume that folds case
 * finds it under another spelling too; the given name where nothing is found.
 */
async function heldName(folder: string, name: string): Promise<string> {
  try {
    const names = await readdir(folder)
    if (names.includes(name)) return name
    await lstat(join(folder, name))
    return names.find((other) => nameKey(other) === nameKey(name)) ?? name
  } catch {
    return name
  }
}

async function isLink(path: string): Promise<boolean> {
  try {
    return (await lstat(path)).isSymbolicLink()
  } catch {
    return false
  }
}

function noPath(path: string): ToolError {
  return new ToolError("invalid_argument", `"${path}" is no path from the desk's root, with "/" between the names.`)
}

function outOfReach(path: string): ToolError {
  const message = `"${path}" is out of reach. Give the path of a draft as the list gives it.`
  return new ToolError("forbidden", message, { details: { reason: "out_of_reach" } })
}

/** The drafts folder that the names of a path lead into, judged before anything at the path is looked at. */
async function folderNamed(desk: Desk, parts: string[], signal?: AbortSignal): Promise<DraftsFolder | undefined> {
  const { areas, folders } = desk.layout
  const isDrafts = (name: string) => nameKey(name) === nameKey(folders.drafts)
  const [first = "", second, third = ""] = parts
  if (second !== undefined && areas.some((area) => nameKey(area.name) === nameKey(first))) {
    const project = await findProject(desk, `${first}/${second}`, signal)
    return parts.length === 4 && isDrafts(third) ? projectDrafts(desk, project) : undefined
  }
  return parts.length === 2 && isDrafts(first) && desk.sight.drafts ? rootDrafts(desk) : undefined
}

/**
 * The draft that a path from the desk's root names, which may not be there: a
 * path that no draft has is refused without a look at what lies there.
 */
export async function draftAt(desk: Desk, path: string, signal?: AbortSignal): Promise<DraftEntry> {
  const parts = path.split("/")
  if (isAbsolute(path) || path.includes("\0") || parts.some((part) => NOT_A_PART.has(part))) throw noPath(path)
  const folder = await folderNamed(desk, parts, signal)
  if (folder === undefined || (await isLink(folder.at))) throw outOfReach(path)
  return entryOf(folder, await heldName(folder.at, parts.at(-1)!))
}
