import { mkdir, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { HIDDEN } from "../drafts/read.testing"
import { readCalls } from "../items/read.testing"
import { emptyCommand, INIT_COMMAND } from "../layout/load.testing"
import type { BoxRecord, TrashPlace } from "../moves/box"
import { realDisk, type Disk } from "../moves/disk"
import { faulty, itemAt } from "../moves/moves.testing"
import { discard, relocate } from "../moves/move"
import { trashReadTool } from "./read"

export { draftsDesk, HIDDEN, withEntryLimit } from "../drafts/read.testing"

export const tool = trashReadTool(INIT_COMMAND, emptyCommand)

export const { call, list } = readCalls(tool)

export const fromsOf = (result: Record<string, any>): string[] => result.entries.map(({ from }: any) => from)

const DAY_MS = 24 * 60 * 60 * 1000

/** The places with a trash, the root as the empty path. */
export const ACME = "Projects/Acme"
export const SECRET = `Projects/${HIDDEN}`

function trashAt(root: string, home: string): TrashPlace {
  const path = home === "" ? ".trash" : `${home}/.trash`
  return { path, at: join(root, path), closed: false }
}

/** The name of a box that no move made, told apart by a number. */
export const boxName = (nth: number) => `20260101T000000-${String(nth).padStart(6, "0")}`

/** A record as a move writes it, of a file discarded so many days and an hour ago. */
export function recordOf(from: string, changes: Partial<Record<keyof BoxRecord, unknown>> = {}, days = 0) {
  const discarded = new Date(Date.now() - days * DAY_MS - 60 * 60 * 1000).toISOString()
  return { version: 1, from, kind: "file", bytes: 1, files: 1, discarded, reason: "discarded", ...changes }
}

/**
 * A box made by hand in the trash of a home: its record, written as given where
 * it is text, and a file under `item` with the record's last name unless `item`
 * is `false`. Returns the box's path from the root.
 */
export async function box(
  root: string,
  home: string,
  nth: number,
  record: string | Record<string, unknown>,
  { item = true as boolean } = {},
): Promise<string> {
  const path = `${trashAt(root, home).path}/${boxName(nth)}`
  await mkdir(join(root, path, "item"), { recursive: true })
  const text = typeof record === "string" ? record : JSON.stringify(record)
  await writeFile(join(root, path, "record.json"), text)
  const from = typeof record === "string" ? "x" : String(record.from)
  if (item) await writeFile(join(root, path, "item", from.split("/").at(-1)!.replaceAll("\0", "") || "x"), "x")
  return path
}

async function place(root: string, home: string, from: string, text: string): Promise<string> {
  const at = join(root, home, from)
  await mkdir(dirname(at), { recursive: true })
  await writeFile(at, text)
  return at
}

/** A file made and discarded as a move does it. `from` is relative to its home. */
export async function discarded(root: string, home: string, from: string, text = "x"): Promise<void> {
  const at = await place(root, home, from, text)
  const facts = { from, bytes: text.length, files: 1 }
  await discard(realDisk, await itemAt(at), trashAt(root, home), facts)
}

async function interrupted(disk: Disk, root: string, home: string, from: string, to?: string): Promise<void> {
  const at = await place(root, home, from, "kept")
  const item = await itemAt(at)
  const facts = { from, bytes: 4, files: 1 }
  const trash = trashAt(root, home)
  const move = to ? relocate(disk, item, join(root, home, to), trash, facts, trash) : discard(disk, item, trash, facts)
  await move.catch(() => {})
}

/** A rename of a file that could not give up its old name in the trash, which leaves a leftover. */
export async function leftoverBox(root: string, home: string, from: string, to: string): Promise<void> {
  const { disk } = faulty(({ op, path }) => op === "unlink" && path.includes("/returned-"))
  await interrupted(disk, root, home, from, to)
}

/** A discard that stopped before the item came and could not take its box away. */
export async function emptyBox(root: string, home: string, from: string): Promise<void> {
  const { disk } = faulty(({ op }) => op === "link" || op === "rmdir")
  await interrupted(disk, root, home, from)
}
