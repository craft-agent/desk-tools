import { basename, dirname, join, posix } from "node:path"
import { isAbortError, ToolError } from "../errors"
import { hasGitForm, isRepository } from "../items/git-ties"
import { isLayoutFolder, leadsDown, noPermission, readItemPath } from "../items/places"
import type { Desk, Project } from "../layout/desk"
import { isDenied } from "../layout/folders"
import { nameKey } from "../layout/names"
import { contentOf, isBoxName, itemIn, readRecord, type Box, type BoxRecord } from "../moves/box"
import { realDisk } from "../moves/disk"
import { failureOf, outOfReachError } from "../moves/failures"
import { lookAt, type Identity, type Look } from "../moves/identity"
import type { Destination, WayBelow } from "../writes/destination"
import { draftNamed, draftWay, isHistory, isTracked, keptWay, strayNamed, type Movable } from "../writes/reach"
import { requireProject, requireWay, wayOn, wayTo } from "../writes/way"
import { isRecorded } from "./names"
import { inboxHome, projectHome, recordsHome, rootHome, tellsProject, type TrashHome } from "./places"
import { judgeBox } from "./untold"

/** One item of a restore, as the call gives it. */
export type Asked = { entry: string; to: string; replace?: true; instruction_files?: true }

/** An entry as far as its spelling, the layout and the caller's settings tell. */
export type NamedEntry = {
  /** As the call gave it. */
  given: string
  /** From the desk's root, by the spellings of the desk. */
  entry: string
  /** As the call gave it, a project that it names by its record named by its folder. */
  to: string
  replace: boolean
  instructionFiles: boolean
  home: TrashHome
  project: Project | undefined
  /** Whether the entry lies in the inbox's trash, where what comes back is data. */
  inbox: boolean
  box: Box
}

/** A box that a call names, as far as looking into it needs. */
export type HeldBox = Pick<NamedEntry, "given" | "home" | "project" | "box">

/**
 * An entry that was found to hold an item which may go back. `at` is where the
 * item lies in the box, `path` and `from` where it lay.
 */
export type OpenedEntry = NamedEntry & Movable & { found: Identity; destination: Destination }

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

export function unknownEntry(entry: string): ToolError {
  return new ToolError("not_found", `There is no entry "${entry}" in a trash.`, {
    details: { reason: "unknown_item" },
  })
}

function otherPlace(entry: string, place: string): ToolError {
  const message = `"${entry}" lay at "${place}". Give that as to.`
  return new ToolError("invalid_argument", message, { details: { reason: "other_place", to: place } })
}

/** The home whose trash an entry's names lead into, if the caller sees it. */
async function homeOf(
  desk: Desk,
  parts: string[],
  project: Project | undefined,
  signal?: AbortSignal,
): Promise<TrashHome | undefined> {
  const [trash = "", box = ""] = parts.slice(-2)
  if (!isLayoutFolder(desk, "trash", trash) || !isBoxName(box)) return undefined
  if (project !== undefined) return parts.length === 4 ? projectHome(desk, project) : undefined
  if (parts.length === 2) return desk.sight.drafts ? rootHome(desk) : undefined
  if (parts.length !== 3) return undefined
  if (isLayoutFolder(desk, "records", parts[0]!)) return recordsHome(desk, signal)
  return desk.sight.inbox && isLayoutFolder(desk, "inbox", parts[0]!) ? inboxHome(desk) : undefined
}

/** The first stage of a restore: the entry and `to` by their names alone. */
export async function namedEntry(desk: Desk, asked: Asked, signal?: AbortSignal): Promise<NamedEntry> {
  const { parts, project } = await readItemPath(desk, asked.entry, signal)
  const home = await homeOf(desk, parts, project, signal)
  if (home === undefined) throw outOfReach(asked.entry)
  const back = await readItemPath(desk, asked.to, signal)
  const name = parts.at(-1)!
  return {
    given: asked.entry,
    entry: `${home.trash.path}/${name}`,
    to: back.parts.join("/"),
    replace: asked.replace === true,
    instructionFiles: asked.instruction_files === true,
    home,
    project,
    inbox: home.path === desk.layout.folders.inbox,
    box: { trash: home.trash, at: join(home.trash.at, name) },
  }
}

/**
 * A way below the inbox: to an item, or deeper, to what a move took out of one
 * and an interruption left in the trash.
 */
function inboxWay(desk: Desk, names: string[]): WayBelow | undefined {
  // A `.git` is no folder on a way, and one that lies loose in the inbox is no item of its own.
  const closed = names.length === 1 ? names : names.slice(0, -1)
  if (isLayoutFolder(desk, "trash", names[0]!) || closed.some(isHistory)) return undefined
  // In a source a `.git` file is only a name that a sender chose, so it takes git's own form to make a repository.
  return { names, repositoriesAllowed: 0, isRepository }
}

/** The way back of the record of a project: to its own place in the folder of the records and nowhere else. */
function recordWay(home: TrashHome, names: string[]): WayBelow | undefined {
  if (!tellsProject(home, names.join("/"))) return undefined
  // No folder of the records is taken for a repository: a person may keep them under git.
  return { names, repositoriesAllowed: names.length - 1, isRepository: isTracked }
}

/**
 * A record is judged like a path that a stranger gives: it is read below its
 * home, and leads only where a restore may put something.
 */
function wayBack(desk: Desk, { home, project, inbox }: NamedEntry, from: string): WayBelow | undefined {
  if (!leadsDown(from)) return undefined
  const names = from.split("/")
  if (home.tells) return recordWay(home, names)
  if (inbox) return inboxWay(desk, names)
  const draft = draftNamed(desk, home, names)
  if (draft?.kind === "draft") return draftWay(draft.names)
  if (project === undefined) return undefined
  const kept = keptWay(project, names)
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

async function readHeld({ box, given }: HeldBox, signal?: AbortSignal) {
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
async function heldItem(desk: Desk, named: HeldBox, signal?: AbortSignal) {
  const { box, home, project, given } = named
  if (!(await isFolderOfEntry(home.at, given))) throw unknownEntry(given)
  // Said of the trash itself, since it takes something away from there to mend it.
  const trash = await lookAtEntry(home.trash.at, given)
  if (trash === undefined) throw unknownEntry(given)
  if (trash.kind !== "folder") throw outOfReachError(home.trash.path)
  if (!(await isFolderOfEntry(box.at, given))) throw unknownEntry(given)
  // Before anything else of the box: one that the caller is not told of is one that is not there.
  if ((await judgeBox(realDisk, home, basename(box.at), signal)) !== "told") throw unknownEntry(given)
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
  // With git's own form it would make a repository of the folder it lies in, where the volume takes its name for
  // `.git`; else a sender named it so.
  if (isHistory(names.at(-1)!)) return hasGitForm(join(dirname(at), ".git"))
  // A folder that lies loose is an item only where it is a repository, and else a source.
  return names.length === 1 && !(await isRepository(at))
}

/**
 * A box and the item in it, where that may go back. `wayBack` gives the way
 * that the `from` of its record stands for, `undefined` where nothing is put
 * there.
 */
export async function openBox(
  desk: Desk,
  held: HeldBox,
  wayBack: (from: string, look: Look) => WayBelow | undefined,
  signal?: AbortSignal,
) {
  const { given, box } = held
  const { record, content, way } = await heldItem(desk, held, signal)
  if (content.state === "empty" || content.state === "leftover") throw notRestorable(given, content.state)
  if (content.state === "unclear" || content.look.kind !== record.kind) throw notRestorable(given, "unclear")
  const back = wayBack(record.from, content.look)
  if (back === undefined) throw notRestorable(given, "place")
  const { at, look } = content
  // The walk judges what lies in the item by its name in the box, which every move leaves as it was.
  if (!isRecorded(box, at, record)) throw notRestorable(given, "unclear")
  return { record, back, at, look, way }
}

/**
 * The second stage: the box and what it holds, and the way back that its record
 * gives, which `to` has to name.
 */
export async function openEntry(desk: Desk, named: NamedEntry, signal?: AbortSignal): Promise<OpenedEntry> {
  const { given, to, home, inbox } = named
  const { record, back, at, look, way } = await openBox(desk, named, (from) => wayBack(desk, named, from), signal)
  const name = back.names.at(-1)!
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
    destination: { ...back, path, base: home.at, baseId: home.id },
  }
}
