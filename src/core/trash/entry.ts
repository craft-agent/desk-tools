import { join, posix } from "node:path"
import { isAbortError, ToolError } from "../errors"
import { isRepository } from "../items/git-ties"
import { isLayoutFolder, leadsDown, noPermission, readItemPath } from "../items/places"
import type { Desk, Project } from "../layout/desk"
import { isDenied } from "../layout/folders"
import { nameKey } from "../layout/names"
import { contentOf, isBoxName, itemIn, readRecord, type Box, type BoxRecord } from "../moves/box"
import { realDisk } from "../moves/disk"
import { failureOf, outOfReachError } from "../moves/failures"
import { lookAt, type Identity, type Look } from "../moves/identity"
import type { Destination } from "../writes/destination"
import {
  DRAFT_REPOSITORIES,
  draftNamed,
  inboxNamed,
  isHistory,
  isTracked,
  strayNamed,
  type Movable,
} from "../writes/reach"
import { requireProject, requireWay, wayOn, wayTo } from "../writes/way"
import { isRecorded } from "./names"
import { inboxHome, projectHome, rootHome, type TrashHome } from "./places"

/** One item of a restore, as the call gives it. */
export type Asked = { entry: string; to: string; replace?: true; instruction_files?: true }

/** An entry as far as its spelling, the layout and the caller's settings tell. */
export type NamedEntry = {
  /** As the call gave it. */
  given: string
  /** From the desk's root, by the spellings of the desk. */
  entry: string
  to: string
  replace: boolean
  instructionFiles: boolean
  home: TrashHome
  project: Project | undefined
  /** Whether the entry lies in the inbox's trash, where what comes back is data. */
  inbox: boolean
  box: Box
}

/**
 * An entry that was found to hold an item which may go back. `at` is where the
 * item lies in the box, `path` and `from` where it lay.
 */
export type OpenedEntry = NamedEntry & Movable & { found: Identity; destination: Destination }

/** Where a record says an item lay, as far as its spelling tells that a restore may put something there. */
type WayBack = Pick<Destination, "names" | "repositoriesAllowed" | "isRepository">

const NOT_RESTORABLE = {
  record: "has no record that can be read, so nobody knows where it lay",
  empty: "holds nothing: a move was interrupted before the item came",
  leftover: "is a leftover: its file has another name, so bringing it back would give one file two",
  unclear: "holds something that cannot be made out",
  place: "has a record that names a place which a restore puts nothing into",
} as const

function notRestorable(entry: string, why: keyof typeof NOT_RESTORABLE): ToolError {
  const message = `"${entry}" ${NOT_RESTORABLE[why]}. A person can take it out of the trash with their own tools.`
  return new ToolError("invalid_argument", message, { details: { reason: "not_restorable" } })
}

function outOfReach(entry: string): ToolError {
  const message = `"${entry}" is out of reach. Give an entry as the list of the trash gives it.`
  return new ToolError("forbidden", message, { details: { reason: "out_of_reach" } })
}

function unknownEntry(entry: string): ToolError {
  return new ToolError("not_found", `There is no entry "${entry}" in a trash.`, {
    details: { reason: "unknown_item" },
  })
}

function otherPlace(entry: string, place: string): ToolError {
  const message = `"${entry}" lay at "${place}". Give that as to.`
  return new ToolError("invalid_argument", message, { details: { reason: "other_place", to: place } })
}

/** The home whose trash an entry's names lead into, if the caller sees it. */
function homeOf(desk: Desk, parts: string[], project: Project | undefined): TrashHome | undefined {
  const [trash = "", box = ""] = parts.slice(-2)
  if (!isLayoutFolder(desk, "trash", trash) || !isBoxName(box)) return undefined
  if (project !== undefined) return parts.length === 4 ? projectHome(desk, project) : undefined
  if (parts.length === 2) return desk.sight.drafts ? rootHome(desk) : undefined
  const isInbox = parts.length === 3 && desk.sight.inbox && isLayoutFolder(desk, "inbox", parts[0]!)
  return isInbox ? inboxHome(desk) : undefined
}

/** The first stage of a restore: the entry and `to` by their names alone. */
export async function namedEntry(desk: Desk, asked: Asked, signal?: AbortSignal): Promise<NamedEntry> {
  const { parts, project } = await readItemPath(desk, asked.entry, signal)
  const home = homeOf(desk, parts, project)
  if (home === undefined) throw outOfReach(asked.entry)
  await readItemPath(desk, asked.to, signal)
  const name = parts.at(-1)!
  return {
    given: asked.entry,
    entry: `${home.trash.path}/${name}`,
    to: asked.to,
    replace: asked.replace === true,
    instructionFiles: asked.instruction_files === true,
    home,
    project,
    inbox: project === undefined && home.path !== "",
    box: { trash: home.trash, at: join(home.trash.at, name) },
  }
}

/** A kept folder or something in it, at any depth; the folder itself is nobody's to put back. */
function keptBack(project: Project, names: string[]): WayBack | undefined {
  const [first = "", ...below] = names
  const kept = project.form.kept.find((name) => nameKey(name) === nameKey(first))
  if (kept === undefined || below.length === 0 || names.some(isHistory)) return undefined
  return { names: [kept, ...below], repositoriesAllowed: 0, isRepository: isTracked }
}

/**
 * A record is judged like a path that a stranger gives: it is read below its
 * home, and leads only where a restore may put something.
 */
function wayBack(desk: Desk, { home, project, inbox }: NamedEntry, from: string): WayBack | undefined {
  if (!leadsDown(from)) return undefined
  const names = from.split("/")
  if (inbox) {
    if (!inboxNamed(desk, [desk.layout.folders.inbox, ...names])) return undefined
    // In a source a `.git` file is only a name that a sender chose, so it takes git's own form to make a repository.
    return { names, repositoriesAllowed: 0, isRepository }
  }
  const draft = draftNamed(desk, home, names)
  if (draft?.kind === "draft") {
    return { names: draft.names, repositoriesAllowed: DRAFT_REPOSITORIES, isRepository: isTracked }
  }
  if (project === undefined) return undefined
  const kept = keptBack(project, names)
  if (kept !== undefined) return kept
  const stray = strayNamed(desk, project, names)
  return stray && { names, repositoriesAllowed: 0, isRepository: isTracked }
}

async function lookAtEntry(at: string, given: string): Promise<Look | undefined> {
  try {
    return await lookAt(realDisk, at)
  } catch (error) {
    if (isDenied(error)) throw noPermission(given)
    throw error
  }
}

/** Whether a folder of its own is at a path of an entry; false where nothing is. */
async function isFolderOfEntry(at: string, given: string): Promise<boolean> {
  const look = await lookAtEntry(at, given)
  if (look !== undefined && look.kind !== "folder") throw outOfReach(given)
  return look !== undefined
}

async function readHeld({ box, given }: NamedEntry, signal?: AbortSignal) {
  const record = await readRecord(realDisk, box, signal)
  if (record === undefined) throw notRestorable(given, "record")
  try {
    return { record, content: await contentOf(realDisk, box, record) }
  } catch (error) {
    if (isAbortError(error)) throw error
    if (isDenied(error)) throw noPermission(given)
    throw failureOf(error, given)
  }
}

/** What a box holds, with its record and the way to the box. */
async function heldItem(desk: Desk, named: NamedEntry, signal?: AbortSignal) {
  const { box, home, project, given } = named
  if (!(await isFolderOfEntry(home.at, given))) throw unknownEntry(given)
  // Said of the trash itself, since it takes something away from there to mend it.
  const trash = await lookAtEntry(home.trash.at, given)
  if (trash === undefined) throw unknownEntry(given)
  if (trash.kind !== "folder") throw outOfReachError(home.trash.path)
  if (!(await isFolderOfEntry(box.at, given))) throw unknownEntry(given)
  await isFolderOfEntry(itemIn(box, ""), given)
  const way = await wayTo(desk.layout.root, itemIn(box, ""), given)
  requireProject(way, home.at, project?.id, given)
  // What was read by way of a link is nobody's to be told.
  const held = await readHeld(named, signal).finally(() => requireWay(way, given))
  return { ...held, way }
}

/** Whether an item of the inbox would be something else at its place than what was let go from there. */
async function changesInbox(names: readonly string[], at: string, kind: BoxRecord["kind"]): Promise<boolean> {
  if (kind !== "folder") return false
  // A folder that lies loose is an item only where it is a repository, and else a source.
  return isHistory(names.at(-1)!) || (names.length === 1 && !(await isRepository(at)))
}

/**
 * The second stage: the box and what it holds, and the way back that its record
 * gives, which `to` has to name.
 */
export async function openEntry(desk: Desk, named: NamedEntry, signal?: AbortSignal): Promise<OpenedEntry> {
  const { given, to, home, inbox, box } = named
  const { record, content, way } = await heldItem(desk, named, signal)
  if (content.state === "empty" || content.state === "leftover") throw notRestorable(given, content.state)
  if (content.state === "unclear" || content.look.kind !== record.kind) throw notRestorable(given, "unclear")
  const back = wayBack(desk, named, record.from)
  if (back === undefined) throw notRestorable(given, "place")
  const { at, look } = content
  const name = back.names.at(-1)!
  // The walk judges what lies in the item by its name in the box, which every move leaves as it was.
  if (!isRecorded(box, at, record)) throw notRestorable(given, "unclear")
  if (inbox && (await changesInbox(back.names, at, look.kind))) throw notRestorable(given, "place")
  const path = posix.join(home.path, ...back.names)
  if (to !== path) throw otherPlace(given, path)
  return {
    ...named,
    path,
    at,
    name,
    from: back.names.join("/"),
    way: await wayOn(way, at, given),
    found: look,
    destination: { ...back, path, base: home.at },
  }
}
