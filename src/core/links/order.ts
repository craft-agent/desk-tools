import { join } from "node:path"
import { throwIfAborted } from "../abort"
import { ToolError } from "../errors"
import { leftOut, type Desk } from "../layout/desk"
import { folderReached } from "../layout/folders"
import { realDisk, type Disk } from "../moves/disk"
import { findKnownProject } from "../projects/find"
import { brokenRecords, knownProjects, recordOf, unreadPlaces, type KnownProject } from "../projects/known"
import { namesRepository, type RepositoryEntry } from "../projects/record"
import { invalid } from "../records/refusals"
import { fits } from "../repositories/address"
import { findClones, type Clone } from "../repositories/clones"
import { inPlaceOrder, linkPlaces } from "./places"
import { orderFolder, type FolderOutcome } from "./project"
import { wantedLinks } from "./wanted"

/** What a change of a record has changed of its repositories. */
export type RecordChange = {
  /** The path of the project whose record was written. */
  project: string
  /** The entries that came or went. */
  entries: readonly RepositoryEntry[]
  /** Its record named a repository until now, so its links are not left alone for naming none. */
  emptied: boolean
}

export type LinksArgs = {
  /** One project, by any of its names; all of them without it. */
  project?: string
  /** Change nothing and give what would be done. */
  check?: boolean
  /** Only the projects that this change concerns. */
  after?: RecordChange
}

/** What a run did, or would do, in the projects of a desk. */
export type LinksOrder = {
  /** The name of the folder of the links, in every project. */
  folder: string
  /** The projects, by their paths, in which there is something to tell. */
  projects: (FolderOutcome & { project: string })[]
  /** How many links are in order, and in how many projects. */
  in_order: number
  in_order_projects: number
  unread_records?: string[]
  /** Areas that cannot be listed, and folders of records that cannot be read. */
  unread?: string[]
  clones_unread?: string[]
  clones_incomplete?: true
  /** The areas with something closed to the caller; absent where one project was asked for. */
  left_out?: string[]
  /** The projects, by their paths, that are left alone since their audience is above the caller's clearance. */
  above_clearance?: string[]
}

/** The name of the folder of the links, refused where the layout cannot keep any. */
export function linksFolder({ layout }: Desk): string {
  const { cloneLinks, records } = layout.folders
  if (cloneLinks === undefined) {
    throw new ToolError(
      "invalid_argument",
      'The layout names no folder for links to clones. A person adds one, such as "clone_links": { "folder": "<name>" }.',
      { details: { reason: "no_clone_links" } },
    )
  }
  if (records === undefined) {
    throw invalid(
      'The layout names no folder for records, so nothing says which repositories a project has. A person adds one, such as "records": { "folder": "<name>" }.',
      "no_records",
    )
  }
  return cloneLinks
}

/**
 * Whether a change of a record concerns a project: it is that of the record, or
 * has an entry that lies above or below one that came or went, or is the same.
 * Nobody else can have won or lost a repository by the change.
 */
function isConcerned(project: KnownProject, { project: changed, entries }: RecordChange): boolean {
  const own = recordOf(project)?.repositories ?? []
  const meet = (held: RepositoryEntry, entry: RepositoryEntry) =>
    fits(held.address, entry.address) || fits(entry.address, held.address)
  return project.path === changed || own.some((held) => entries.some((entry) => meet(held, entry)))
}

/**
 * Whether links are kept for a project: it has a folder, and its record can be
 * read and names a repository, or is that of the one that has `emptied` it.
 */
function isLinked(project: KnownProject, emptied: string | undefined): boolean {
  const record = recordOf(project)
  if (project.folder === undefined || record === undefined) return false
  return namesRepository(record) || project.path === emptied
}

async function idsOf(clones: readonly Clone[]): Promise<Map<string, string>> {
  const ids = new Map<string, string>()
  for (const { path } of clones) {
    const id = await folderReached(path)
    if (id !== undefined) ids.set(id, path)
  }
  return ids
}

const hasNews = ({ made, replaced, taken_away, taken, elsewhere, unnamed, failed, no_folder }: FolderOutcome) =>
  no_folder || [made, replaced, taken_away, taken, elsewhere, unnamed, failed].some((list) => list.length > 0)

/**
 * Puts the links to their clones in the projects' folders in order. It is
 * refused before a clone is looked for where the layout names no folder for
 * links or none for records.
 */
export async function orderLinks(
  desk: Desk,
  { project, check = false, after }: LinksArgs = {},
  { signal, disk = realDisk }: { signal?: AbortSignal; disk?: Disk } = {},
): Promise<LinksOrder> {
  const folder = linksFolder(desk)
  const known = await knownProjects(desk, signal)
  const asked = project === undefined ? known.projects : [findKnownProject(known, project)]
  const { root, clones: clonePlaces } = desk.layout
  const found = await findClones(clonePlaces, root, signal)
  const places = await linkPlaces(clonePlaces, root, found.unread)
  const clones = inPlaceOrder(found.clones, places)
  const ids = await idsOf(clones)
  const result: LinksOrder = { folder, projects: [], in_order: 0, in_order_projects: 0 }
  const concerned = after === undefined ? asked : asked.filter((own) => isConcerned(own, after))
  const emptied = after?.emptied ? after.project : undefined
  const linked = concerned.filter((own) => isLinked(own, emptied))
  // What others of an audience above the clearance have is not known, though `open_places` lets the caller in.
  const above = linked.filter(({ audience }) => !desk.sight.within(audience))
  const unseen = found.incomplete || found.unread.length > 0
  for (const own of linked.filter((project) => !above.includes(project))) {
    throwIfAborted(signal)
    const wanted = wantedLinks(known.projects, own, clones)
    const at = { disk, dir: join(own.folder!.dir, folder), clones: ids, places, own: wanted.own }
    const options = { check, incomplete: found.incomplete, unseen, signal }
    const { outcome, right } = await orderFolder(at, wanted, options)
    const inOrder = right + (check ? 0 : outcome.made.length + outcome.replaced.length)
    result.in_order += inOrder
    result.in_order_projects += inOrder > 0 ? 1 : 0
    if (hasNews(outcome)) result.projects.push({ project: own.path, ...outcome })
  }
  const broken = brokenRecords(known.projects)
  const unread = unreadPlaces(known)
  const closed = project === undefined ? leftOut(desk, known.areas, []) : []
  return {
    ...result,
    ...(broken.length > 0 && { unread_records: broken }),
    ...(unread.length > 0 && { unread }),
    ...(found.unread.length > 0 && { clones_unread: found.unread }),
    ...(found.incomplete && { clones_incomplete: true as const }),
    ...(closed.length > 0 && { left_out: closed }),
    ...(above.length > 0 && { above_clearance: above.map(({ path }) => path) }),
  }
}
