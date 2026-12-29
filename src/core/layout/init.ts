import { lstat, mkdir, open, rm, stat, type FileHandle } from "node:fs/promises"
import { dirname, join } from "node:path"
import { throwIfAborted } from "../abort"
import { ToolError } from "../errors"
import { hasSystemCode } from "../grant/store"
import { DEFAULT_AUDIENCE, type Audience } from "./audience"
import { LAYOUT_VERSION } from "./check"
import { rootPath } from "./folders"
import { layoutFileSchema, type LayoutFile } from "./schema"

/** The folder names a new layout gets: a person reads them in the file before it is written, and changes them there. */
const PROPOSED_FOLDERS = {
  drafts: "drafts",
  inbox: "inbox",
  trash: ".trash",
  kept: ["docs", "data", "assets"],
} as const

/** The mode of a folder that only its owner's account may open. */
const OWNER_FOLDER_MODE = 0o700

/** The mode of a new layout file, which holds names that only its owner's account may read. */
const OWNER_FILE_MODE = 0o600

/** The codes by which the system says that the account may not make something. */
const NO_PERMISSION_CODES = ["EACCES", "EPERM", "EROFS"] as const

/** The codes by which making a folder says that something else now lies in its way. */
const CHANGED_CODES = ["EEXIST", "ENOTDIR", "ENOENT"] as const

/** What a person has to say for a new layout; everything else in it is proposed. */
export type InitAnswers = {
  root: string
  areas: readonly { name: string; audience: Audience }[]
  inbox: Audience
}

/** The folders a layout names that are not there, and the places where something else lies instead. */
export type FolderPlan = {
  make: readonly { path: string; restricted: boolean }[]
  blocked: readonly string[]
}

type PlannedFolder = FolderPlan["make"][number]

/** What lies where a folder belongs. */
type Standing = "folder" | "nothing" | "taken"

/** The default is left out of a file, so that only what differs stands in it. */
function mark(audience: Audience): { audience?: Audience } {
  return audience === DEFAULT_AUDIENCE ? {} : { audience }
}

/** The layout proposed for these answers, with the root as it was given. */
export function proposeLayout({ root, areas, inbox }: InitAnswers): LayoutFile {
  return {
    version: LAYOUT_VERSION,
    root,
    drafts: { folder: PROPOSED_FOLDERS.drafts },
    inbox: { folder: PROPOSED_FOLDERS.inbox, ...mark(inbox) },
    trash: { folder: PROPOSED_FOLDERS.trash },
    form: { kept: [...PROPOSED_FOLDERS.kept] },
    areas: areas.map(({ name, audience }) => ({ name, ...mark(audience) })),
  }
}

/** The text of a layout file. Parsing it first puts the keys in the schema's order, which is the documented one. */
export function layoutText(file: LayoutFile): string {
  return `${JSON.stringify(layoutFileSchema.parse(file), null, 2)}\n`
}

/** A link counts as taken here, since only the root may be one. */
async function standing(path: string): Promise<Standing> {
  try {
    return (await lstat(path)).isDirectory() ? "folder" : "taken"
  } catch (error) {
    return hasSystemCode(error, "ENOENT") ? "nothing" : "taken"
  }
}

/** As `standing`, but a link to a folder is one. A link whose target is gone stays taken. */
async function rootStanding(path: string): Promise<Standing> {
  try {
    return (await stat(path)).isDirectory() ? "folder" : "taken"
  } catch (error) {
    if (!hasSystemCode(error, "ENOENT")) return "taken"
    return (await standing(path)) === "nothing" ? "nothing" : "taken"
  }
}

/**
 * What `init` would have to make for a layout, without the folders of any
 * project. Below a root that is not there nothing is looked at, and below one
 * that is taken nothing is planned. A trash is never planned, since the first
 * discard makes it, but what lies in its way is blocked all the same.
 */
export async function planFolders(file: LayoutFile, home?: string, signal?: AbortSignal): Promise<FolderPlan> {
  throwIfAborted(signal)
  const root = rootPath(file.root, home)
  if (root === undefined) return { make: [], blocked: [file.root] }
  const atRoot = await rootStanding(root)
  if (atRoot === "taken") return { make: [], blocked: [root] }

  const marked = [
    ...file.areas,
    { name: file.drafts.folder, audience: file.drafts.audience },
    { name: file.inbox.folder, audience: file.inbox.audience },
  ]
  const below = marked.map(({ name, audience }) => ({ path: join(root, name), restricted: audience === "restricted" }))
  if (atRoot === "nothing") return { make: [{ path: root, restricted: true }, ...below], blocked: [] }

  const make: PlannedFolder[] = []
  const blocked: string[] = []
  for (const folder of below) {
    throwIfAborted(signal)
    const found = await standing(folder.path)
    if (found === "nothing") make.push(folder)
    else if (found === "taken") blocked.push(folder.path)
  }

  const inbox = join(root, file.inbox.folder)
  const inboxThere = !blocked.includes(inbox) && make.every(({ path }) => path !== inbox)
  for (const folder of inboxThere ? [root, inbox] : [root]) {
    throwIfAborted(signal)
    const trash = join(folder, file.trash.folder)
    if ((await standing(trash)) === "taken") blocked.push(trash)
  }
  return { make, blocked }
}

function changed(path: string): ToolError {
  return new ToolError("stale", `"${path}" cannot be made: something else is in the way now. Run the command again.`)
}

/** What a failure to make something at a path is told as; one of another kind stays as it is. */
function makingError(error: unknown, path: string): unknown {
  if (NO_PERMISSION_CODES.some((code) => hasSystemCode(error, code))) {
    return new ToolError("forbidden", `There is no permission to make "${path}".`)
  }
  return CHANGED_CODES.some((code) => hasSystemCode(error, code)) ? changed(path) : error
}

/** The folders that are to hold the root, with the usual mode. */
async function makeAbove(root: string): Promise<void> {
  try {
    await mkdir(dirname(root), { recursive: true })
  } catch (error) {
    throw makingError(error, dirname(root))
  }
}

/** Whether the folder was made; one that appeared since the plan is left as it is. */
async function makeFolder({ path, restricted }: PlannedFolder, isRoot: boolean): Promise<boolean> {
  try {
    await mkdir(path, restricted ? { mode: OWNER_FOLDER_MODE } : {})
    return true
  } catch (error) {
    if (!hasSystemCode(error, "EEXIST")) throw makingError(error, path)
    const found = isRoot ? await rootStanding(path) : await standing(path)
    if (found === "folder") return false
    throw changed(path)
  }
}

/**
 * Makes the folders of a plan in its order, touching nothing that is there.
 * Each one it makes is told at once, so that a caller knows them also when a
 * later step fails.
 */
export async function makeFolders(
  plan: FolderPlan,
  onMade: (path: string) => void,
  signal?: AbortSignal,
): Promise<void> {
  const [first, second] = plan.make
  // The root leads a plan when it is to be made, and only then does the next folder lie in the first.
  const root = first && second && dirname(second.path) === first.path ? first.path : undefined
  for (const folder of plan.make) {
    throwIfAborted(signal)
    const isRoot = folder.path === root
    if (isRoot) await makeAbove(folder.path)
    if (await makeFolder(folder, isRoot)) onMade(folder.path)
  }
}

/** Opens a file that was not there: the exclusive flag refuses a link too, so none is followed. */
async function createFile(path: string): Promise<FileHandle> {
  try {
    await mkdir(dirname(path), { recursive: true, mode: OWNER_FOLDER_MODE })
  } catch (error) {
    throw makingError(error, dirname(path))
  }
  try {
    return await open(path, "wx", OWNER_FILE_MODE)
  } catch (error) {
    if (!hasSystemCode(error, "EEXIST")) throw makingError(error, path)
    throw new ToolError("stale", `"${path}" is there already, and is never replaced.`)
  }
}

/** Writes the layout file where there is none, and leaves none behind that is only partly written. */
export async function writeNewLayout(path: string, text: string): Promise<void> {
  const handle = await createFile(path)
  try {
    try {
      await handle.writeFile(text)
      await handle.sync()
    } finally {
      await handle.close()
    }
  } catch (error) {
    await rm(path, { force: true })
    throw error
  }
}
