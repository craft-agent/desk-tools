import { chmod, lstat, mkdir, mkdtemp, realpath, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { folderId } from "./folders"
import { loadLayout, type Layout } from "./load"
import type { LayoutProblem } from "./problems"

const made: string[] = []

/** The command that a refusal for the layout is to name. */
export const INIT_COMMAND = "demo-cli init"

/** The command that empties the trashes of a layout file's desk, as the tools of the tests name it. */
export const emptyCommand = (layoutFile: string) => `demo-cli trash empty ${layoutFile}`

/** A new empty folder, by its real path. */
export async function temporaryFolder(): Promise<string> {
  const folder = await realpath(await mkdtemp(join(tmpdir(), "layout-")))
  made.push(folder)
  return folder
}

export async function removeTemporaryFolders(): Promise<void> {
  await Promise.all(made.splice(0).map((folder) => rm(folder, { recursive: true, force: true })))
}

export async function makeFolders(root: string, ...paths: string[]): Promise<void> {
  for (const path of paths) await mkdir(join(root, path), { recursive: true })
}

/** Runs `check` while a folder has a mode, and sets it back so that it can be removed. */
export async function withMode(folder: string, mode: number, check: () => Promise<void>): Promise<void> {
  await chmod(folder, mode)
  try {
    await check()
  } finally {
    await chmod(folder, 0o700)
  }
}

/** The `folderId` of what lies at a path. */
export async function idOf(path: string): Promise<string> {
  return folderId(await lstat(path, { bigint: true }))
}

/** The smallest valid file for a desk at `root`, with what a test changes. */
export function smallest(root: string, changes: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    version: 1,
    root,
    drafts: { folder: "drafts" },
    inbox: { folder: "inbox" },
    trash: { folder: ".trash" },
    areas: [],
    ...changes,
  }
}

/** The smallest file as text with this text as its areas, for what no value can hold, such as a key given twice. */
export function withAreas(root: string, areas: string): string {
  return JSON.stringify(smallest(root)).replace('"areas":[]', () => `"areas":[${areas}]`)
}

/** Writes a layout file into a folder of its own; a string or bytes are written as they are. */
export async function layoutFile(content: unknown): Promise<string> {
  const file = join(await temporaryFolder(), "layout.json")
  const asItIs = typeof content === "string" || Buffer.isBuffer(content)
  await writeFile(file, asItIs ? content : JSON.stringify(content))
  return file
}

/** A desk with these areas and folders, and its layout file. */
export async function deskOf(
  areas: unknown[],
  folders: string[] = [],
  changes: Record<string, unknown> = {},
): Promise<{ root: string; file: string }> {
  const root = await temporaryFolder()
  await makeFolders(root, ...folders)
  return { root, file: await layoutFile(smallest(root, { areas, ...changes })) }
}

export async function readyLayout(file: string): Promise<Layout> {
  const reading = await loadLayout(file)
  if (reading.state !== "ready") throw new Error(`Expected a ready layout, got ${JSON.stringify(reading)}`)
  return reading.layout
}

export async function problemsOf(file: string): Promise<LayoutProblem[]> {
  const reading = await loadLayout(file)
  if (reading.state !== "invalid") throw new Error(`Expected an invalid layout, got ${reading.state}`)
  return reading.problems
}

/** The kind and place of each problem. */
export async function placesOf(file: string): Promise<string[]> {
  return (await problemsOf(file)).map(({ kind, where }) => `${kind} ${where}`.trim())
}

/** Whether the volume of a folder holds two spellings for one name. */
export async function foldsCase(folder: string): Promise<boolean> {
  await mkdir(join(folder, "probe"))
  try {
    await stat(join(folder, "PROBE"))
    return true
  } catch {
    return false
  }
}
