import { lstat, realpath, stat } from "node:fs/promises"
import { homedir } from "node:os"
import { isAbsolute, join, resolve } from "node:path"
import { throwIfAborted } from "../abort"
import { hasSystemCode } from "../grant/store"
import type { Audience } from "./audience"
import type { CheckedArea, CheckedLayout, ProjectForm } from "./check"
import { isDotName, isPlainName, nameKey } from "./names"
import { layoutProblem, type LayoutProblem } from "./problems"

const HOME_MARK = "~"

/** The mode of a folder that only its owner's account may open. */
export const OWNER_FOLDER_MODE = 0o700

/** The codes by which the system says that the account may not make something. */
const NO_PERMISSION_CODES = ["EACCES", "EPERM", "EROFS"] as const

/** What holds for one project that the layout names; `name` is as the file spells it. */
export type ProjectMark = { name: string; audience: Audience; form: ProjectForm }

export type LayoutArea = {
  name: string
  /** Absolute. */
  path: string
  /** Whether the folder exists. */
  there: boolean
  /** The folder's `folderId`, `undefined` where it is not there. */
  id: string | undefined
  audience: Audience
  form: ProjectForm
  /** The projects the file names, by `folderId`, since two spellings can be one folder. */
  marks: ReadonlyMap<string, ProjectMark>
  /** The projects the file names that have no folder of their own, by `nameKey`, since only a record can be theirs. */
  withoutFolder: ReadonlyMap<string, ProjectMark>
}

/** What lies at a path, a link there not followed: a folder, nothing, or anything else, also what cannot be looked at. */
type Found = { id: string } | "nothing" | "other"

/** What tells one folder from another, from `lstat` with `{ bigint: true }`. */
export function folderId(stats: { dev: bigint; ino: bigint }): string {
  return `${stats.dev}:${stats.ino}`
}

/**
 * The absolute path the file's root stands for, found without looking at the
 * disk, so that a root that is not there yet has one too; `undefined` when it
 * stands for none. `~` stands for `home`, which is a parameter because not
 * every runtime follows a change of `HOME` while it runs.
 */
export function rootPath(root: string, home?: string): string | undefined {
  try {
    if (root !== HOME_MARK && !root.startsWith(`${HOME_MARK}/`)) return isAbsolute(root) ? resolve(root) : undefined
    const base = home ?? homedir()
    return isAbsolute(base) ? resolve(join(base, root.slice(HOME_MARK.length))) : undefined
  } catch {
    return undefined
  }
}

/** The real path of the root the file names, or `undefined` when no folder is there. */
export async function resolveRoot(root: string, home?: string): Promise<string | undefined> {
  const path = rootPath(root, home)
  if (path === undefined) return undefined
  try {
    const real = await realpath(path)
    return (await stat(real)).isDirectory() ? real : undefined
  } catch {
    return undefined
  }
}

/** Whether an error says that nothing is at a path: it, or a folder on the way, is gone or no folder. */
export function isGone(error: unknown): boolean {
  return hasSystemCode(error, "ENOENT") || hasSystemCode(error, "ENOTDIR")
}

/** Whether an error says that the account may not look. */
export function isDenied(error: unknown): boolean {
  return hasSystemCode(error, "EACCES") || hasSystemCode(error, "EPERM")
}

/** Whether an error says that the account may not make something. */
export function mayNotMake(error: unknown): boolean {
  return NO_PERMISSION_CODES.some((code) => hasSystemCode(error, code))
}

async function lookAt(path: string): Promise<Found> {
  try {
    const stats = await lstat(path, { bigint: true })
    return stats.isDirectory() ? { id: folderId(stats) } : "other"
  } catch (error) {
    return hasSystemCode(error, "ENOENT") ? "nothing" : "other"
  }
}

/** The `folderId` of the folder at a path, or `undefined` where none of its own is. */
export async function folderAt(path: string): Promise<string | undefined> {
  const found = await lookAt(path)
  return typeof found === "string" ? undefined : found.id
}

/** The id of the folder a path leads to, a link followed, or `undefined` where it leads to none. */
export async function folderReached(path: string): Promise<string | undefined> {
  try {
    const stats = await stat(path, { bigint: true })
    return stats.isDirectory() ? folderId(stats) : undefined
  } catch {
    return undefined
  }
}

/**
 * The projects an area names, each found as a folder of its own and marked by
 * that folder, or by its name where its entry says that it may be without one
 * and none is there. `marked` holds the folders that any area has an entry for,
 * since two areas can show one folder.
 */
async function findMarks(
  path: string,
  area: CheckedArea,
  at: number,
  marked: Set<string>,
  problems: LayoutProblem[],
  signal: AbortSignal | undefined,
): Promise<Pick<LayoutArea, "marks" | "withoutFolder">> {
  const marks = new Map<string, ProjectMark>()
  const withoutFolder = new Map<string, ProjectMark>()
  for (const [index, { name, audience, form, folder }] of area.projects.entries()) {
    throwIfAborted(signal)
    if (!isPlainName(name) || isDotName(name)) continue
    const found = await lookAt(join(path, name))
    const where = ["areas", at, "projects", index, "name"]
    if (typeof found !== "string") {
      if (marked.has(found.id)) {
        const detail = `"${name}" in "${area.name}" is the folder of another entry.`
        problems.push(layoutProblem("same_project", where, detail, area.name))
      } else {
        marked.add(found.id)
        marks.set(found.id, { name, audience, form })
      }
    } else if (folder !== "none") {
      const detail = `"${name}" in "${area.name}" is not there, or is no folder of its own. Where only its record is to stay, give its entry "folder": "none".`
      problems.push(layoutProblem("project_folder", where, detail, area.name))
    } else if (withoutFolder.has(nameKey(name))) {
      const detail = `"${name}" in "${area.name}" is the name of another entry.`
      problems.push(layoutProblem("same_project", where, detail, area.name))
    } else {
      withoutFolder.set(nameKey(name), { name, audience, form })
    }
  }
  return { marks, withoutFolder }
}

/**
 * What is wrong where the inbox, the drafts folder at the root or a folder of
 * records is, by its device and number, the folder of an area, of a project
 * that the file names or of another of these: a folder can be mounted in two
 * places. One that the layout does not name, that is not there, or that is no
 * folder of its own, is compared with none.
 */
export async function rootFolderProblems(
  root: string,
  folders: { drafts: string; inbox: string; records?: string; people?: string },
  areas: readonly Pick<LayoutArea, "id" | "marks">[],
): Promise<LayoutProblem[]> {
  const taken = new Set(areas.flatMap(({ id, marks }) => [...(id === undefined ? [] : [id]), ...marks.keys()]))
  const problems: LayoutProblem[] = []
  for (const key of ["drafts", "inbox", "records", "people"] as const) {
    const name = folders[key]
    if (name === undefined || !isPlainName(name)) continue
    const id = await folderAt(join(root, name))
    if (id === undefined) continue
    if (taken.has(id)) {
      problems.push(
        layoutProblem("same_area", [key, "folder"], `"${name}" at the root is also another folder of the layout.`),
      )
    }
    taken.add(id)
  }
  return problems
}

/**
 * The areas and their projects as they lie below the root, and what is wrong
 * with them there. A name that is no plain name is not looked up, since it
 * could lead anywhere.
 */
export async function findAreas(
  root: string,
  areas: CheckedLayout["areas"],
  signal: AbortSignal | undefined,
): Promise<{ areas: LayoutArea[]; problems: LayoutProblem[] }> {
  const problems: LayoutProblem[] = []
  const seen = new Set<string>()
  const marked = new Set<string>()
  const result: LayoutArea[] = []
  for (const [at, area] of areas.entries()) {
    throwIfAborted(signal)
    const { name, audience, form } = area
    if (!isPlainName(name)) continue
    const path = join(root, name)
    const found = await lookAt(path)
    const where = ["areas", at, "name"]
    if (found === "other") {
      problems.push(layoutProblem("area_folder", where, `"${name}" at the root is no folder of its own.`, name))
    } else if (found !== "nothing") {
      if (seen.has(found.id)) {
        problems.push(layoutProblem("same_area", where, `"${name}" is the folder of another area.`, name))
      }
      seen.add(found.id)
    }
    const entries = await findMarks(path, area, at, marked, problems, signal)
    const id = typeof found === "string" ? undefined : found.id
    result.push({ name, path, there: id !== undefined, id, audience, form, ...entries })
  }
  return { areas: result, problems }
}
