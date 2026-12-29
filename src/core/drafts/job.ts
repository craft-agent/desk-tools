import { constants } from "node:fs"
import { access, lstat, mkdir, readdir } from "node:fs/promises"
import { dirname } from "node:path"
import { ToolError } from "../errors"
import { hasSystemCode } from "../grant/store"
import { noPermission } from "../items/places"
import type { Audience } from "../layout/audience"
import { deskChanged, openDesk, type Desk, type Project } from "../layout/desk"
import { folderAt, isDenied, isGone, mayNotMake, OWNER_FOLDER_MODE } from "../layout/folders"
import { compareNames } from "../layout/names"
import type { ToolContext } from "../tool"
import {
  draftFolderName,
  isJobName,
  localDay,
  MAX_JOB_NAME_LENGTH,
  proposedJobName,
  readDraftName,
  type DraftName,
} from "./name"
import { draftsFolders, entryOf, type DraftEntry, type DraftsFolder } from "./places"

/** What a call says of the job whose draft it opens. */
export type JobArgs = { name: string; project?: string; no_project?: boolean }

/** Where the draft of a job belongs, for a caller that may put one there. */
export type JobPlace = {
  desk: Desk
  folder: DraftsFolder
  /** The project that owns the job; a draft at the desk's root has none. */
  project: Project | undefined
  audience: Audience
}

/** A draft's folder, whether or not it is there yet. */
export type JobDraft = DraftEntry & { draft: DraftName }

/**
 * The folder that a call opens; `isNew` says that the call makes it. `others`
 * are the further drafts of the place, the latest start first.
 */
export type OpenedDraft = { entry: JobDraft; isNew: boolean; others: readonly JobDraft[] }

function outOfReach(message: string): ToolError {
  return new ToolError("forbidden", message, { details: { reason: "out_of_reach" } })
}

function notADraftsFolder(path: string): ToolError {
  return outOfReach(`"${path}" is out of reach. A drafts folder is a folder of its own, no link and no file.`)
}

function notWritable(path: string): ToolError {
  const details = { reason: "not_writable" }
  return new ToolError("forbidden", `There is no permission to make a folder in "${path}".`, { details })
}

function notADraft(path: string): ToolError {
  const message = `"${path}" is taken by something that is no draft. Give the job another name.`
  return new ToolError("invalid_argument", message, { details: { reason: "taken" } })
}

function checkArguments({ name, project, no_project }: JobArgs): void {
  if (!isJobName(name)) {
    const proposal = proposedJobName(name)
    const rule = `use lowercase letters and digits with single hyphens between them, at most ${MAX_JOB_NAME_LENGTH} characters`
    const example = proposal === undefined ? "" : `, such as "${proposal}"`
    throw new ToolError("invalid_argument", `"${name}" is no name for a draft: ${rule}${example}.`)
  }
  const folder = readDraftName(name)
  if (folder !== undefined) {
    // A folder's name has the form of a job's as well, and would get a second day in front.
    const message = `"${name}" is the name of a draft's folder. Give the job's name, "${folder.job}".`
    throw new ToolError("invalid_argument", message)
  }
  if ((project !== undefined) !== (no_project === true)) return
  const message = "Say which project owns the job with project, or no_project: true when no single one does."
  throw new ToolError("invalid_argument", message)
}

/** Fails for a drafts folder that is there and is a link, a file or not to be looked at. */
async function checkDraftsFolder({ path, at }: DraftsFolder): Promise<void> {
  let stats
  try {
    stats = await lstat(at)
  } catch (error) {
    if (isDenied(error)) throw noPermission(path)
    if (isGone(error)) return
    throw error
  }
  if (!stats.isDirectory()) throw notADraftsFolder(path)
}

/**
 * The place of a job's draft, refused for wrong arguments, a project that the
 * caller may not see and a drafts folder that no tool reaches.
 */
export async function jobPlace(args: JobArgs, ctx: ToolContext, initCommand: string): Promise<JobPlace> {
  checkArguments(args)
  const desk = await openDesk(ctx, initCommand)
  const scope = { project: args.project, rootOnly: args.project === undefined }
  const { folders, named } = await draftsFolders(desk, scope, ctx.signal)
  const [folder] = folders
  if (folder === undefined) {
    throw outOfReach(`"${desk.layout.folders.drafts}" is out of reach. Give the project that owns the job.`)
  }
  await checkDraftsFolder(folder)
  return { desk, folder, project: named, audience: named?.audience ?? desk.layout.audiences.drafts }
}

/** The folders of a drafts folder whose names have a draft's form, the latest start first. */
async function listedDrafts({ folder }: JobPlace): Promise<JobDraft[]> {
  let entries
  try {
    entries = await readdir(folder.at, { withFileTypes: true })
  } catch (error) {
    if (isGone(error)) return []
    if (isDenied(error)) throw noPermission(folder.path)
    throw error
  }
  return entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entryOf(folder, entry.name))
    .filter((entry): entry is JobDraft => entry.draft !== undefined)
    .sort((a, b) => compareNames(b.draft.started, a.draft.started) || compareNames(a.name, b.name))
}

/** The draft that a job has among listed ones: the first, which started last. */
function foundDraft(drafts: readonly JobDraft[], job: string): OpenedDraft | undefined {
  const entry = drafts.find(({ draft }) => draft.job === job)
  return entry && { entry, isNew: false, others: drafts.filter((draft) => draft !== entry) }
}

/** The folder a job that starts now gets. */
function todaysDraft({ folder }: JobPlace, job: string, now: Date): JobDraft {
  const started = localDay(now)
  return { ...entryOf(folder, draftFolderName(started, job)), draft: { started, job } }
}

/** What is used where today's name is taken: the job's draft that has appeared meanwhile. */
async function appearedDraft(place: JobPlace, job: string, path: string): Promise<OpenedDraft> {
  const appeared = foundDraft(await listedDrafts(place), job)
  if (appeared === undefined) throw notADraft(path)
  return appeared
}

async function isFree(path: string, drafts: string): Promise<boolean> {
  try {
    await lstat(path)
    return false
  } catch (error) {
    if (isDenied(error)) throw noPermission(drafts)
    if (isGone(error)) return true
    throw error
  }
}

/** What a call would open as things stand, without making anything. */
export async function plannedDraft(place: JobPlace, job: string, now: Date): Promise<OpenedDraft> {
  const drafts = await listedDrafts(place)
  const found = foundDraft(drafts, job)
  if (found !== undefined) return found
  const entry = todaysDraft(place, job, now)
  if (await isFree(entry.at, place.folder.path)) return { entry, isNew: true, others: drafts }
  return appearedDraft(place, job, entry.path)
}

/** The folder that holds the drafts folder of a place, on the disk and as a person knows it. */
function holderOf({ desk, folder, project }: JobPlace): { at: string; path: string } {
  return { at: dirname(folder.at), path: project?.path ?? desk.layout.root }
}

/** Fails where the system would not let a new draft be made, so that nobody is asked about it. */
export async function checkWritable(place: JobPlace): Promise<void> {
  const { folder } = place
  const target = (await isFree(folder.at, folder.path)) ? holderOf(place) : folder
  try {
    await access(target.at, constants.W_OK | constants.X_OK)
  } catch (error) {
    if (mayNotMake(error)) throw notWritable(target.path)
    if (isGone(error)) throw deskChanged()
    throw error
  }
}

/** Makes one folder, closed to others where the place is restricted; false where the name is taken. */
async function makeFolder(at: string, parent: string, { audience }: JobPlace): Promise<boolean> {
  try {
    await mkdir(at, audience === "restricted" ? { mode: OWNER_FOLDER_MODE } : {})
    return true
  } catch (error) {
    if (hasSystemCode(error, "EEXIST")) return false
    if (mayNotMake(error)) throw notWritable(parent)
    if (isGone(error)) throw deskChanged()
    throw error
  }
}

/** Makes the drafts folder of a place where it is missing, in a project that is still the one that was found. */
async function readyDraftsFolder(place: JobPlace): Promise<void> {
  const { folder, project } = place
  if (project !== undefined && (await folderAt(project.dir)) !== project.id) throw deskChanged()
  if (await makeFolder(folder.at, holderOf(place).path, place)) return
  if ((await folderAt(folder.at)) === undefined) throw notADraftsFolder(folder.path)
}

/**
 * The draft of a job: the one that is there, else a folder made for today by a
 * step that fails where the name is taken. A taken name is looked at again, so
 * that calls that run at once end in one folder.
 */
export async function openedDraft(place: JobPlace, job: string, now: Date): Promise<OpenedDraft> {
  const drafts = await listedDrafts(place)
  const found = foundDraft(drafts, job)
  if (found !== undefined) return found
  await readyDraftsFolder(place)
  const entry = todaysDraft(place, job, now)
  if (await makeFolder(entry.at, place.folder.path, place)) return { entry, isNew: true, others: drafts }
  return appearedDraft(place, job, entry.path)
}
