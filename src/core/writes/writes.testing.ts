import { spawnSync } from "node:child_process"
import { mkdir, readdir, readFile, truncate, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { refusal } from "../layout/desk.testing"
import { deskOf, emptyCommand, INIT_COMMAND, temporaryFolder } from "../layout/load.testing"
import { invoke, type ToolContext, type ToolOptions } from "../tool"
import { trashAddTool } from "../trash/add"

export const tool = trashAddTool(INIT_COMMAND, emptyCommand)

export const HIDDEN = "Secret Prospect"

export const DRAFTS = "Projects/Acme/drafts"

/** Two files of this size are one byte more than a number says exactly. */
export const HALF = 2 ** 52

/**
 * The projects `Acme` and `Ledger`, a hidden one, `Garden` with a form of its
 * own, and `Birch` in another area, each with a form that knows `docs` and
 * `README.md`.
 */
export function writesDesk(folders: string[] = []) {
  const form = { kept: ["docs"], other: ["README.md"] }
  const projects = [
    { name: HIDDEN, audience: "restricted" },
    { name: "Garden", form: "free" },
  ]
  const areas = [
    { name: "Projects", form, projects },
    { name: "Home", form },
  ]
  const made = ["Acme", "Ledger", "Garden", HIDDEN].map((name) => `Projects/${name}`)
  return deskOf(areas, [...made, "Home/Birch", ...folders])
}

/** A file with a text, with the folders on the way. */
export async function put(root: string, path: string, text = "x"): Promise<void> {
  await mkdir(dirname(join(root, path)), { recursive: true })
  await writeFile(join(root, path), text)
}

/** A file of `HALF` bytes, which takes no room, or `undefined` where the volume makes none. */
export async function sparseFile(): Promise<string | undefined> {
  const folder = await temporaryFolder()
  await put(folder, "sparse", "")
  const file = join(folder, "sparse")
  return truncate(file, HALF).then(
    () => file,
    () => undefined,
  )
}

/** One byte more than a number says exactly, which `node:fs` makes no file of. */
const TOO_LARGE = "9007199254740993"

/** Gives a file a size that no number can say; false where the program or the volume does not. */
export const resize = (path: string) => spawnSync("truncate", ["-s", TOO_LARGE, path]).status === 0

/** Whether the volume makes files of these sizes, which take no room there, and the program for the second is there. */
export async function makesSparseFiles(): Promise<{ half: boolean; huge: boolean }> {
  const file = await sparseFile()
  return { half: file !== undefined, huge: file !== undefined && resize(file) }
}

/** A form that is accepted once `meanwhile` has happened, as another program acts while a person reads. */
export const answering = (meanwhile: () => unknown) => async () => {
  await meanwhile()
  return true
}

export type Extras = Partial<Pick<ToolContext, "confirm" | "signal">>

/** Calls the tool on the desk of a layout file, as an entry point does. */
export function add(
  file: string,
  paths: string[],
  options: ToolOptions = {},
  extras: Extras = {},
): Promise<Record<string, any>> {
  return invoke(tool, { paths }, { cwd: "/", options: { layout_file: file, ...options }, ...extras })
}

export const refused = (file: string, paths: string[], options: ToolOptions = {}) => refusal(add(file, paths, options))

/** What a call is told is wrong with each of its paths, by the path. */
export async function reasonsOf(file: string, paths: string[], options: ToolOptions = {}) {
  const { details } = await refused(file, paths, options)
  const each = (details as { refused: { path: string; reason: string }[] }).refused
  return Object.fromEntries(each.map(({ path, reason }) => [path, reason]))
}

/** The record of the box that a result names. */
export async function recordIn(root: string, entry: string): Promise<Record<string, unknown>> {
  return JSON.parse(await readFile(join(root, entry, "record.json"), "utf8"))
}

/** The names in a folder of the desk, none where it is not there. */
export async function namesIn(root: string, path: string): Promise<string[]> {
  return (await readdir(join(root, path)).catch(() => [])).sort()
}
