import type { BigIntStats } from "node:fs"
import { lstat } from "node:fs/promises"
import { join, posix } from "node:path"
import { isToolError, ToolError } from "../errors"
import { hasSystemCode } from "../grant/store"
import { inboxItemAt } from "../inbox/places"
import { isRepository, pointsToRepository } from "../items/git-ties"
import { heldName, isLayoutFolder, noPermission, readItemPath, type ItemPlace } from "../items/places"
import { isSystemFile } from "../items/walk"
import type { Desk, Project } from "../layout/desk"
import { isDenied, isGone } from "../layout/folders"
import { isGitEntry, isKnownInProject } from "../layout/known"
import { nameKey } from "../layout/names"
import { recordPlace } from "../projects/known"
import { inboxHome, projectHome, recordsHome, rootHome, tellsProject, type TrashHome } from "../trash/places"
import type { WayBelow } from "./destination"
import { judgeAll } from "./refusals"
import { requireProject, wayTo, type Way } from "./way"

/**
 * An item that a call moves, the place whose trash it belongs to, and `from`,
 * where it lies from there. `way` leads to it from the desk's root.
 */
export type Movable = ItemPlace & { home: TrashHome; from: string; way: Way }

type Found = Omit<Movable, "way">

/** What a call takes out of the inbox; `holder` is the item's folder that it lay in, absent for an item itself. */
export type FromInbox = Movable & { holder?: { path: string; at: string } }

/** A path into the inbox as far as its spelling tells: an item, or something below one. */
export type InboxNames = { home: TrashHome; parts: string[] }

/** How many names of a path lead to an item of the inbox at most: the inbox, a source's folder and the item. */
const ITEM_PARTS = 3

/** What a path names as far as its spelling, the layout and the caller's settings tell; `names` lead from the home. */
export type Named = (
  { kind: "draft" | "stray" | "record"; home: TrashHome; names: string[] } | { kind: "inbox"; home: TrashHome }
) & {
  /** The `folderId` of the project whose folder is the home. */
  project?: string
}

/** Which of the named places a call takes from, and what the refusal of any other path asks for. */
export type Reach = { takes: (named: Named) => boolean; ask: string }

/** The reach of a discard: every place that has a name here. */
const ANY_NAMED: Reach = {
  takes: () => true,
  ask: "Give the path of a draft, of something in one, of an inbox item, of an entry that the layout does not know in a project's folder, or of the record of a project.",
}

/** The first folders on a way into a draft, which may be repositories: the drafts folder and the draft's own. */
export const DRAFT_REPOSITORIES = 2

function outOfReach(path: string, { ask }: Reach): ToolError {
  return new ToolError("forbidden", `"${path}" is out of reach. ${ask}`, { details: { reason: "out_of_reach" } })
}

function unknownItem(path: string): ToolError {
  return new ToolError("not_found", `There is no item "${path}".`, { details: { reason: "unknown_item" } })
}

/** A repository's own folder of history, which moves with the folder that holds it. */
export const isHistory = (name: string) => nameKey(name) === ".git"

/** A draft, or something in one, by the names from its home; `undefined` for any other path. */
export function draftNamed(desk: Desk, home: TrashHome, names: string[]): Named | undefined {
  const [first = "", ...below] = names
  if (!isLayoutFolder(desk, "drafts", first) || below.length === 0 || below.some(isHistory)) return undefined
  return { kind: "draft", home, names: [desk.layout.folders.drafts, ...below] }
}

/** An entry of a project's own folder that its form does not know; a project of a free form has none. */
export function strayNamed(desk: Desk, project: Project, names: string[]): Named | undefined {
  const [name, ...below] = names
  if (name === undefined || below.length > 0 || project.form.free) return undefined
  if (isKnownInProject(desk, project.form, name) || isGitEntry(name)) return undefined
  return { kind: "stray", home: projectHome(desk, project), names: [name] }
}

export function inboxNamed(desk: Desk, parts: string[]): Named | undefined {
  const [first = "", second = ""] = parts
  if (!desk.sight.inbox || !isLayoutFolder(desk, "inbox", first) || parts.length < 2 || parts.length > 3) {
    return undefined
  }
  if (parts.length === 2 && isHistory(second)) return undefined
  // Where the volume tells the two apart, a source can have a name that means the trash's: no restore
  // could put anything back into it, so nothing is taken from it either.
  if (isLayoutFolder(desk, "trash", second)) return undefined
  return { kind: "inbox", home: inboxHome(desk) }
}

/** The way to a draft, or to something in one, by the names from its home. */
export function draftWay(names: string[]): WayBelow {
  return { names, repositoriesAllowed: DRAFT_REPOSITORIES, throughDrafts: true, isRepository: isTracked }
}

/** A kept folder of a project or something in it, at any depth, by the names from the project's folder. */
export function keptWay(project: Project, names: string[]): WayBelow | undefined {
  const [first = "", ...below] = names
  const kept = project.form.kept.find((name) => nameKey(name) === nameKey(first))
  if (kept === undefined || below.length === 0 || names.some(isHistory)) return undefined
  return { names: [kept, ...below], repositoriesAllowed: 0, isRepository: isTracked }
}

/** A record by its path, also one that the caller may not know of: that one is refused where it is looked for. */
async function recordNamed(desk: Desk, parts: string[], signal?: AbortSignal): Promise<Named | undefined> {
  const [folder = "", ...names] = parts
  if (!isLayoutFolder(desk, "records", folder) || !recordPlace(desk, names)) return undefined
  return { kind: "record", home: (await recordsHome(desk, signal))!, names }
}

/** What a path names, told without a look at anything that lies there. */
export async function namedAt(desk: Desk, path: string, reach: Reach, signal?: AbortSignal): Promise<Named> {
  const { parts, project } = await readItemPath(desk, path, signal)
  let named: Named | undefined
  if (project !== undefined) {
    const below = parts.slice(2)
    const inProject = draftNamed(desk, projectHome(desk, project), below) ?? strayNamed(desk, project, below)
    named = inProject && { ...inProject, project: project.id }
  } else {
    const draft = desk.sight.drafts ? draftNamed(desk, rootHome(desk), parts) : undefined
    named = draft ?? inboxNamed(desk, parts) ?? (await recordNamed(desk, parts, signal))
  }
  if (named === undefined || !reach.takes(named)) throw outOfReach(path, reach)
  return named
}

/** What lies on a way, a link not followed. */
async function statsOnWay(at: string, path: string): Promise<BigIntStats> {
  try {
    return await lstat(at, { bigint: true })
  } catch (error) {
    if (isGone(error) || hasSystemCode(error, "ENAMETOOLONG")) throw unknownItem(path)
    if (isDenied(error)) throw noPermission(path)
    throw error
  }
}

/** The end of a way, which may be a link or a repository; a file that the system keeps is nobody's item. */
async function requireItem(at: string, name: string, path: string): Promise<void> {
  const stats = await statsOnWay(at, path)
  if (isSystemFile(name, stats.isFile())) throw unknownItem(path)
}

/** A folder on the way to an item: one of its own, which a link or a file is not. */
async function requireFolderOnWay(at: string, path: string, reach: Reach): Promise<void> {
  const stats = await statsOnWay(at, path)
  if (stats.isSymbolicLink()) throw outOfReach(path, reach)
  if (!stats.isDirectory()) throw unknownItem(path)
}

/** An item of the inbox, whose way `inboxItemAt` judges; `path` is what the call gave, which can lead below it. */
async function inboxFound(desk: Desk, home: TrashHome, path: string, reach: Reach, itemPath = path): Promise<Found> {
  let item
  try {
    item = await inboxItemAt(desk, itemPath)
  } catch (error) {
    throw isToolError(error) && error.details?.reason === "out_of_reach" ? outOfReach(path, reach) : error
  }
  await requireItem(item.at, item.name, path)
  const from = item.source === null ? item.name : `${item.source}/${item.name}`
  return { path: item.path, at: item.at, name: item.name, home, from }
}

/** Whether git keeps track of what lies in a folder of a draft, where its `.git` is a file as well. */
export async function isTracked(at: string): Promise<boolean> {
  return (await isRepository(at)) || (await pointsToRepository(at))
}

/**
 * The item at a named path, gone to name by name from its home: every folder on
 * the way is one of its own, and none inside a draft is a repository.
 */
async function foundAt(desk: Desk, named: Named, path: string, reach: Reach): Promise<Found> {
  if (named.kind === "inbox") return inboxFound(desk, named.home, path, reach)
  const { kind, home, names } = named
  const held: string[] = []
  let at = home.at
  // Any other home was judged by the names that lead to it.
  if (kind === "record") await requireFolderOnWay(at, path, reach)
  for (const [index, given] of names.entries()) {
    const isLast = index === names.length - 1
    // The drafts folder is called as the layout spells it, as a list gives it.
    const name = kind === "draft" && index === 0 ? given : await heldName(at, given)
    at = join(at, name)
    held.push(name)
    if (isLast) continue
    await requireFolderOnWay(at, path, reach)
    if (index >= DRAFT_REPOSITORIES && (await isTracked(at))) throw outOfReach(path, reach)
  }
  const name = held.at(-1)!
  await requireItem(at, name, path)
  const from = held.join("/")
  // Only after the same looks as for a record that is not there.
  if (kind === "record" && !tellsProject(home, from)) throw unknownItem(path)
  return { path: posix.join(home.path, from), at, name, home, from }
}

/** The item at a named path, with the way to it from the desk's root. */
export async function movableAt(desk: Desk, named: Named, path: string, reach: Reach): Promise<Movable> {
  const item = await foundAt(desk, named, path, reach)
  const way = await wayTo(desk.layout.root, item.at, path)
  requireProject(way, item.home.at, named.project, path)
  return { ...item, way }
}

/** What a path names in the inbox, which may lie below an item, told without a look at anything that lies there. */
export async function inboxNamesAt(desk: Desk, path: string, reach: Reach, signal?: AbortSignal): Promise<InboxNames> {
  const { parts, project } = await readItemPath(desk, path, signal)
  const named = project === undefined ? inboxNamed(desk, parts.slice(0, ITEM_PARTS)) : undefined
  if (named === undefined || !reach.takes(named)) throw outOfReach(path, reach)
  return { home: named.home, parts }
}

/**
 * The item of the inbox at a path, or what lies in one, gone to name by name:
 * the item's folder and every folder below it on the way is one of its own and
 * no repository. A sender chooses the names there, so only git's own form
 * makes one.
 */
export async function inboxMovableAt(
  desk: Desk,
  { home, parts }: InboxNames,
  path: string,
  reach: Reach,
): Promise<FromInbox> {
  const item = await inboxFound(desk, home, path, reach, parts.slice(0, ITEM_PARTS).join("/"))
  let { at, name } = item
  const below: string[] = []
  for (const given of parts.slice(ITEM_PARTS)) {
    await requireFolderOnWay(at, path, reach)
    if (await isRepository(at)) throw outOfReach(path, reach)
    name = await heldName(at, given)
    at = join(at, name)
    below.push(name)
  }
  if (below.length > 0) await requireItem(at, name, path)
  const way = await wayTo(desk.layout.root, at, path)
  return {
    ...item,
    path: posix.join(item.path, ...below),
    at,
    name,
    from: posix.join(item.from, ...below),
    way,
    ...(below.length > 0 && { holder: { path: item.path, at: item.at } }),
  }
}

/**
 * The items that the paths of a call name, or the refusal of those that are
 * none. What the paths alone tell is judged for all of them first, so that
 * nothing on the disk is looked at while one of them is out of reach.
 */
export async function movablesAt(desk: Desk, paths: readonly string[], signal?: AbortSignal): Promise<Movable[]> {
  const named = await judgeAll(paths, paths, (path) => namedAt(desk, path, ANY_NAMED, signal))
  return judgeAll(named, paths, (item, path) => movableAt(desk, item, path, ANY_NAMED))
}
