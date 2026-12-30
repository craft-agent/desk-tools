import type { Dirent } from "node:fs"
import { lstat, readdir } from "node:fs/promises"
import { basename, isAbsolute, join, sep } from "node:path"
import { throwIfAborted } from "../abort"
import { ToolError } from "../errors"
import type { Desk, Project } from "../layout/desk"
import { isGone } from "../layout/folders"
import type { Layout } from "../layout/load"
import { compareNames, nameKey } from "../layout/names"
import { findProject } from "../projects/find"
import { statsAt } from "./stats"
import { hasReplacedBytes, isSystemFile } from "./walk"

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

/**
 * The name of an entry as the disk spells it, since a volume that folds case
 * finds it under another spelling too; the given name where nothing is found.
 */
export async function heldName(folder: string, name: string): Promise<string> {
  try {
    const names = await readdir(folder)
    if (names.includes(name)) return name
    await lstat(join(folder, name))
    return names.find((other) => nameKey(other) === nameKey(name)) ?? name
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
 * path is looked at.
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
  return { parts, project: intoArea ? await findProject(desk, `${first}/${second}`, signal) : undefined }
}
