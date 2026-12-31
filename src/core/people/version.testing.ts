import { lstat, readdir, writeFile } from "node:fs/promises"
import { join, posix } from "node:path"
import { emptyCommand, INIT_COMMAND } from "../layout/load.testing"
import { isBoxName } from "../moves/box"
import { writeCalls } from "../projects/calls.testing"
import type { ToolOptions } from "../tool"
import { box, recordOf } from "../trash/read.testing"
import { personDiscardTool } from "./discard"
import { personEditTool } from "./edit"
import { call, emptyPeople, ROLODEX } from "./read.testing"
import { personRestoreTool } from "./restore"
import { textOfRecord, writingDesk } from "./write.testing"

export { emptyCommand }
export { records, textOfRecord as recordText, writingDesk as versionDesk } from "./write.testing"

export const discarding = writeCalls(personDiscardTool(INIT_COMMAND, emptyPeople))
export const restoring = writeCalls(personRestoreTool(INIT_COMMAND))
export const editing = writeCalls(personEditTool(INIT_COMMAND))

export const PEOPLE_TRASH = `${ROLODEX}/.trash`

export const JANE_CARD = `${ROLODEX}/jane-doe.json`

export const letGo = (file: string, person: string, options: ToolOptions = {}) =>
  discarding.call(file, { person }, options)

export const bringBack = (file: string, entry: string, args: Record<string, unknown> = {}, options: ToolOptions = {}) =>
  restoring.call(file, { entry, ...args }, options)

export const versions = (file: string, args: Record<string, unknown> = {}, options: ToolOptions = {}) =>
  call(file, { method: "discarded", ...args }, options)

/** A desk with a record of Jane, who is recorded as `Jane Doe`. */
export const janeDesk = (more: Record<string, object | string> = {}) =>
  writingDesk({ "jane-doe": { names: ["Jane Doe"], notes: ["Short messages."] }, ...more })

/** The names of the boxes in the trash of the records of people. */
export async function boxes(root: string): Promise<string[]> {
  const names = await readdir(join(root, PEOPLE_TRASH)).catch(() => [])
  return names.filter(isBoxName).sort()
}

/**
 * A box made by hand in the trash of the records of people, of a file that lay
 * at `from` there and holds `text`; without one the box is empty.
 */
export async function peopleBox(
  root: string,
  nth: number,
  from: string,
  text?: string,
  changes: Record<string, unknown> = {},
): Promise<string> {
  const entry = await box(root, ROLODEX, nth, recordOf(from, changes), { item: false })
  if (text !== undefined) await writeFile(join(root, entry, "item", posix.basename(from)), text)
  return entry
}

/** The text of a valid record with these names. */
export const recordWith = (...names: string[]) => JSON.stringify({ version: 1, names })

/** What has to be the same of a record's file after the way into the trash and back. */
export async function fileState(path: string) {
  const { ino, mode, mtimeMs, size, nlink } = await lstat(path)
  return { ino, mode: mode & 0o777, mtimeMs, size, nlink }
}

export const stateOfRecord = async (root: string, person = "jane-doe") => ({
  text: await textOfRecord(root, person),
  ...(await fileState(join(root, ROLODEX, `${person}.json`))),
})
