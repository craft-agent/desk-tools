import { join } from "node:path"
import { heldName, isLayoutFolder, isLink, outOfReach, readEntries, readItemPath } from "../items/places"
import { listProjects, type AreaProjects, type Desk, type Project } from "../layout/desk"
import { findProject } from "../projects/find"
import { readDraftName, type DraftName } from "./name"

/** `path` is from the desk's root, `at` on the disk; `project` is the project's path, `null` at the root. */
export type DraftsFolder = { path: string; at: string; project: string | null }

/** One entry of a drafts folder; `draft` is what its name says, if it has the form of one. */
export type DraftEntry = DraftsFolder & { name: string; draft: DraftName | undefined }

/** One project's drafts, or those at the root alone; neither is all the caller sees. */
export type DraftScope = { project?: string; rootOnly?: boolean }

function rootDrafts({ layout }: Desk): DraftsFolder {
  const { root, folders } = layout
  return { path: folders.drafts, at: join(root, folders.drafts), project: null }
}

function projectDrafts({ layout }: Desk, { path, dir }: Project): DraftsFolder {
  const { drafts } = layout.folders
  return { path: `${path}/${drafts}`, at: join(dir, drafts), project: path }
}

/**
 * The drafts folders a call is about, the areas that were listed to find them
 * and, where the call names one, the project.
 */
export async function draftsFolders(
  desk: Desk,
  { project, rootOnly }: DraftScope,
  signal?: AbortSignal,
): Promise<{ folders: DraftsFolder[]; areas: AreaProjects[]; named?: Project }> {
  if (project !== undefined) {
    const named = await findProject(desk, project, signal)
    return { folders: [projectDrafts(desk, named)], areas: [], named }
  }
  const root = desk.sight.drafts ? [rootDrafts(desk)] : []
  if (rootOnly) return { folders: root, areas: [] }
  const areas = await listProjects(desk, signal)
  const ofProjects = areas.flatMap(({ projects }) => projects.map((found) => projectDrafts(desk, found)))
  return { folders: [...root, ...ofProjects], areas }
}

/** The entry of a name in a drafts folder, whether or not it is there. */
export function entryOf(folder: DraftsFolder, name: string): DraftEntry {
  const { path, at, project } = folder
  return { path: `${path}/${name}`, at: join(at, name), project, name, draft: readDraftName(name) }
}

/** The entries of one drafts folder, or `"unread"` where they cannot be known. */
export async function draftEntries(folder: DraftsFolder, signal?: AbortSignal): Promise<DraftEntry[] | "unread"> {
  const entries = await readEntries(folder.at, signal)
  return entries === "unread" ? entries : entries.map((entry) => entryOf(folder, entry.name))
}

/** The drafts folder that the names of a path lead into; `project` is the one the path goes into, if it does. */
function folderNamed(desk: Desk, parts: string[], project: Project | undefined): DraftsFolder | undefined {
  const isDrafts = (name: string) => isLayoutFolder(desk, "drafts", name)
  const [first = "", , third = ""] = parts
  if (project !== undefined) return parts.length === 4 && isDrafts(third) ? projectDrafts(desk, project) : undefined
  return parts.length === 2 && isDrafts(first) && desk.sight.drafts ? rootDrafts(desk) : undefined
}

/**
 * The draft that a path from the desk's root names, which may not be there: a
 * path that no draft has is refused without a look at what lies there.
 */
export async function draftAt(desk: Desk, path: string, signal?: AbortSignal): Promise<DraftEntry> {
  const { parts, project } = await readItemPath(desk, path, signal)
  const folder = folderNamed(desk, parts, project)
  if (folder === undefined || (await isLink(folder.at))) throw outOfReach(path, "draft")
  return entryOf(folder, await heldName(folder.at, parts.at(-1)!))
}
