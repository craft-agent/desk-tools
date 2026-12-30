import type { Dirent } from "node:fs"
import { join } from "node:path"
import { readEntries } from "../items/entries"
import { AUDIENCES, type Audience } from "../layout/audience"
import { listProjects, type AreaProjects, type Desk, type Project } from "../layout/desk"
import type { LayoutArea } from "../layout/folders"
import { compareNames, isDotName, isPlainName, nameKey } from "../layout/names"
import { readRecordFile, type ProjectRecord, type RecordReading } from "./record"

const RECORD_SUFFIX = ".json"

/** A project that the caller may see: by its folder, by its record, or by both. */
export type KnownProject = {
  name: string
  area: string
  /** From the desk's root, such as `Projects/Acme`, also where there is no folder. */
  path: string
  audience: Audience
  folder?: Project
  /** `file` is from the desk's root. */
  record?: { file: string; reading: RecordReading }
}

export type KnownProjects = {
  /** As `listProjects` gives them; `leftOut` also where a record alone was left out. */
  areas: readonly AreaProjects[]
  /** By area in the layout's order, then by name as everywhere. */
  projects: readonly KnownProject[]
  /** Folders of records that cannot be read, from the desk's root. */
  unread: readonly string[]
  /** Folders of records that hold something which is no record, from the desk's root. */
  strayIn: readonly string[]
}

/** What a project's record says, where it has one that can be read. */
export function recordOf({ record }: KnownProject): ProjectRecord | undefined {
  return record?.reading.state === "there" ? record.reading.record : undefined
}

/** The files of the records that are broken: what they would say of their projects is not known. */
export function brokenRecords(projects: readonly KnownProject[]): string[] {
  return projects.flatMap(({ record }) => (record?.reading.state === "broken" ? [record.file] : []))
}

export function sortedByPath(projects: readonly KnownProject[]): KnownProject[] {
  return [...projects].sort((a, b) => compareNames(a.path, b.path))
}

/** A record as its folder lists it, not opened: `name` is that of its project, `file` from the desk's root. */
type RecordFile = { name: string; file: string; at: string }

/** What lies in the folder of the records, by area, nothing of it opened. */
type RecordFolders = {
  areas: Map<LayoutArea, RecordFile[]>
  unread: string[]
  strayIn: string[]
}

/** The records of one area as they go to its folders, `alone` those of a project that has none. */
type Claimed = { byFolder: Map<Project, RecordFile>; alone: RecordFile[]; leftOut: boolean }

function isPassedOver({ layout }: Desk, name: string): boolean {
  return isDotName(name) || nameKey(name) === nameKey(layout.folders.trash)
}

/** The name of the project whose record an entry is, or `undefined` where it is none. */
function recordName(entry: string): string | undefined {
  if (!entry.endsWith(RECORD_SUFFIX)) return undefined
  const name = entry.slice(0, -RECORD_SUFFIX.length)
  return isPlainName(name) && !isDotName(name) ? name : undefined
}

/** The folder of records that is an area's: the one spelled like it, else the only one whose name means it. */
function folderOfArea(area: LayoutArea, entries: readonly Dirent[]): Dirent | undefined {
  const spelled = entries.find(({ name }) => name === area.name)
  if (spelled !== undefined) return spelled
  const meaning = entries.filter(({ name }) => nameKey(name) === nameKey(area.name))
  return meaning.length === 1 ? meaning[0] : undefined
}

/** The records of one area's folder, by name; `stray` says that something else lies there. */
function recordsIn(desk: Desk, at: string, path: string, entries: readonly Dirent[]) {
  const records: RecordFile[] = []
  let stray = false
  for (const { name: entry } of entries) {
    if (isPassedOver(desk, entry)) continue
    const name = recordName(entry)
    if (name === undefined) stray = true
    else records.push({ name, file: `${path}/${entry}`, at: join(at, entry) })
  }
  return { records: records.sort((a, b) => compareNames(a.name, b.name)), stray }
}

/**
 * The records that there are, told by names alone. A folder of an area is
 * named where the caller sees the area as a whole, and no entry ever is: a name
 * there can be that of a hidden project.
 */
async function listRecords(desk: Desk, folder: string, signal: AbortSignal | undefined): Promise<RecordFolders> {
  const found: RecordFolders = { areas: new Map(), unread: [], strayIn: [] }
  const root = join(desk.layout.root, folder)
  const entries = await readEntries(root, signal)
  if (entries === "unread") return { ...found, unread: [folder] }
  const top = entries.filter(({ name }) => !isPassedOver(desk, name))
  const taken = new Set<Dirent>()
  for (const area of desk.layout.areas) {
    const own = folderOfArea(area, top)
    if (own === undefined) continue
    taken.add(own)
    const at = join(root, own.name)
    const path = `${folder}/${own.name}`
    const held = await readEntries(at, signal)
    if (held === "unread") {
      if (desk.sight.area(area)) found.unread.push(path)
      continue
    }
    const { records, stray } = recordsIn(desk, at, path, held)
    if (stray && desk.sight.area(area)) found.strayIn.push(path)
    found.areas.set(area, records)
  }
  if (taken.size < top.length) found.strayIn.unshift(folder)
  return found
}

/** The audience that the layout's entries give a project without a folder: the narrowest of those that mean its name. */
function audienceOfEntry(area: LayoutArea, name: string): Audience | undefined {
  const key = nameKey(name)
  const marked = [...area.marks.values(), ...area.withoutFolder.values()]
    .filter((mark) => nameKey(mark.name) === key)
    .map(({ audience }) => AUDIENCES.indexOf(audience))
  return marked.length === 0 ? undefined : AUDIENCES[Math.max(...marked)]
}

/** Whether something in an area is closed to the caller: a folder there, or a project that has none. */
function isPartlyClosed({ sight }: Desk, { area, leftOut }: AreaProjects): boolean {
  const withoutFolder = [...area.withoutFolder.values()]
  return leftOut || withoutFolder.some(({ audience }) => !sight.project(area, undefined, audience))
}

/**
 * Gives each record to the folder spelled like it, else to the only one that it
 * means and that has no record yet. One that means a hidden folder and is
 * spelled like no visible one is left out. It is told by names alone.
 */
export function claimRecords({ projects, hidden }: AreaProjects, records: readonly RecordFile[]): Claimed {
  const claimed: Claimed = { byFolder: new Map(), alone: [], leftOut: false }
  const hiddenKeys = new Set([...hidden].map(nameKey))
  const spelled = new Map(projects.map((project) => [project.name, project]))
  const others: RecordFile[] = []
  for (const record of records) {
    const project = spelled.get(record.name)
    if (project !== undefined) claimed.byFolder.set(project, record)
    else if (hiddenKeys.has(nameKey(record.name))) claimed.leftOut = true
    else others.push(record)
  }
  for (const record of others) {
    const key = nameKey(record.name)
    const [project, ...more] = projects.filter(
      (candidate) => nameKey(candidate.name) === key && !claimed.byFolder.has(candidate),
    )
    if (project !== undefined && more.length === 0) claimed.byFolder.set(project, record)
    else claimed.alone.push(record)
  }
  return claimed
}

/** A record that the caller may see, opened; `undefined` where it has gone meanwhile. */
async function opened({ file, at }: RecordFile, signal: AbortSignal | undefined): Promise<KnownProject["record"]> {
  const reading = await readRecordFile(at, signal)
  return reading.state === "missing" ? undefined : { file, reading }
}

/** The projects of one area with their records; who may see a record is decided before it is opened. */
async function knownInArea(
  desk: Desk,
  entry: AreaProjects,
  records: readonly RecordFile[],
  signal: AbortSignal | undefined,
): Promise<{ area: AreaProjects; projects: KnownProject[] }> {
  const { area } = entry
  // Which projects of an area that cannot be listed are hidden is not known.
  const { byFolder, alone, leftOut } = claimRecords(entry, entry.unlisted ? [] : records)
  let hasHidden = leftOut
  const projects: KnownProject[] = []
  for (const folder of entry.projects) {
    const { name, path, audience } = folder
    const own = byFolder.get(folder)
    const record = own && (await opened(own, signal))
    projects.push({ name, area: area.name, path, audience, folder, ...(record && { record }) })
  }
  // A record that neither a folder nor an entry vouches for can be that of a hidden project whose folder was renamed.
  const mayBeHidden = isPartlyClosed(desk, entry)
  for (const own of alone) {
    const { name } = own
    const ofEntry = audienceOfEntry(area, name)
    const audience = ofEntry ?? area.audience
    if (!desk.sight.project(area, undefined, audience) || (ofEntry === undefined && mayBeHidden)) {
      hasHidden = true
      continue
    }
    const record = await opened(own, signal)
    if (record) projects.push({ name, area: area.name, path: `${area.name}/${name}`, audience, record })
  }
  return {
    area: hasHidden ? { ...entry, leftOut: true } : entry,
    projects: projects.sort((a, b) => compareNames(a.name, b.name)),
  }
}

async function findKnownProjects(desk: Desk, signal: AbortSignal | undefined): Promise<KnownProjects> {
  const listed = await listProjects(desk, signal)
  const folder = desk.layout.folders.records
  const found = folder === undefined ? undefined : await listRecords(desk, folder, signal)
  const inAreas = []
  for (const entry of listed) {
    inAreas.push(await knownInArea(desk, entry, found?.areas.get(entry.area) ?? [], signal))
  }
  return {
    areas: inAreas.map(({ area }) => area),
    projects: inAreas.flatMap(({ projects }) => projects),
    unread: found?.unread ?? [],
    strayIn: found?.strayIn ?? [],
  }
}

const workedOut = new WeakMap<Desk, Promise<KnownProjects>>()

/**
 * The projects that the caller may see, those that a record alone tells of
 * among them. A record that the caller may not see is not opened. They are
 * worked out once for an open desk.
 */
export function knownProjects(desk: Desk, signal?: AbortSignal): Promise<KnownProjects> {
  const known = workedOut.get(desk) ?? findKnownProjects(desk, signal)
  workedOut.set(desk, known)
  return known
}

/** The areas of a desk: those its known projects were worked out from, where they were, else listed now. */
export async function deskAreas(desk: Desk, signal?: AbortSignal): Promise<readonly AreaProjects[]> {
  return (await workedOut.get(desk))?.areas ?? listProjects(desk, signal)
}
