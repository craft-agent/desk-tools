import { lstat, readdir } from "node:fs/promises"
import { isAbsolute, join, sep } from "node:path"
import { ToolError } from "../errors"
import type { Desk, Project } from "../layout/desk"
import { folderId } from "../layout/folders"
import type { Layout } from "../layout/load"
import { nameKey } from "../layout/names"
import { findProject } from "../projects/find"
import { statsAt } from "./stats"

export { readEntries } from "./entries"

/** An item that a read measures: `path` from the desk's root, `at` on the disk, `name` as the disk has it. */
export type ItemPlace = { path: string; at: string; name: string }

/** What a read calls its items. */
export type ItemNoun = "draft" | "item"

const WITH_ARTICLE: Readonly<Record<ItemNoun, string>> = { draft: "a draft", item: "an item" }

const NOT_A_PART: ReadonlySet<string> = new Set(["", ".", ".."])

/** The other paths an item is known by: the desk's root as the layout's file gives it can reach it through a link. */
export function itemSpellings({ root, givenRoot }: Layout, path: string): string[] {
  return givenRoot === root ? [] : [join(givenRoot, path)]
}

/**
 * The name of an entry as the disk spells it, since a volume that folds case
 * finds it under another spelling too; the given name where nothing is found.
 * A volume can keep names apart that `nameKey` takes for one, such as two that
 * differ by a joiner alone, so the entry it found is told by its number.
 */
export async function heldName(folder: string, name: string): Promise<string> {
  const idOf = async (entry: string) => folderId(await lstat(join(folder, entry), { bigint: true }))
  try {
    const names = await readdir(folder)
    if (names.includes(name)) return name
    const found = await idOf(name)
    for (const other of names) {
      if (nameKey(other) === nameKey(name) && (await idOf(other)) === found) return other
    }
    return name
  } catch {
    return name
  }
}

/** Whether a link lies at a path; what cannot be looked at is left to what looks next. */
export async function isLink(path: string): Promise<boolean> {
  return (await statsAt(path))?.isSymbolicLink() === true
}

/** Whether a name means one of the folders that the layout names, as a volume compares names. */
export function isLayoutFolder({ layout }: Desk, folder: keyof Layout["folders"], name: string): boolean {
  const named = layout.folders[folder]
  return named !== undefined && nameKey(name) === nameKey(named)
}

export function outOfReach(path: string, noun: ItemNoun): ToolError {
  const message = `"${path}" is out of reach. Give the path of ${WITH_ARTICLE[noun]} as the list gives it.`
  return new ToolError("forbidden", message, { details: { reason: "out_of_reach" } })
}

/** The refusal of what lies at a path that the caller may reach and the system does not let it look at. */
export function noPermission(path: string): ToolError {
  const details = { reason: "unreadable" }
  return new ToolError("forbidden", `There is no permission to look at "${path}".`, { details })
}

/**
 * Whether a path is spelled as one that leads down from a place: with names
 * alone, and "/" between them. A name that holds the system's own separator is
 * a path there.
 */
export function leadsDown(path: string): boolean {
  const isName = (part: string) => !NOT_A_PART.has(part) && !part.includes(sep)
  return !isAbsolute(path) && !path.includes("\0") && path.split("/").every(isName)
}

/**
 * The names of a path from the desk's root, judged by its spelling and, where
 * it leads into an area, by whether the caller sees the project it names: a
 * hidden one gets the answer of one that nobody has, before anything at the
 * path is looked at. Where a name from a record stands for the project, the
 * names that come back are those of its folder.
 */
export async function readItemPath(
  desk: Desk,
  path: string,
  signal?: AbortSignal,
): Promise<{ parts: string[]; project: Project | undefined }> {
  if (!leadsDown(path)) {
    throw new ToolError("invalid_argument", `"${path}" is no path from the desk's root, with "/" between the names.`)
  }
  const parts = path.split("/")
  const [first = "", second] = parts
  const intoArea = second !== undefined && desk.layout.areas.some((area) => nameKey(area.name) === nameKey(first))
  if (!intoArea) return { parts, project: undefined }
  const project = await findProject(desk, `${first}/${second}`, signal)
  const isFolderPath = nameKey(first) === nameKey(project.area) && nameKey(second) === nameKey(project.name)
  return { parts: isFolderPath ? parts : [project.area, project.name, ...parts.slice(2)], project }
}
