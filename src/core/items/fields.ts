import { z } from "zod"
import { MAX_PAGE_ROWS } from "../page"
import type { ToolOptions } from "../tool"
import { ITEM_KINDS } from "./kind"
import type { Measure } from "./walk"

const DAY_MS = 24 * 60 * 60 * 1000

/** The most days a read can be asked about, as for the settings that give days. */
const MAX_DAYS = 3650

/**
 * The most path text in the tree of a result and in each other list of paths,
 * as docs/conventions.md gives them: a name from outside can be long, and a
 * harness cuts a long answer wherever it happens to.
 */
export const MAX_TREE_PATH_BYTES = 64 * 1024
export const MAX_LIST_PATH_BYTES = 16 * 1024

export const countSchema = z.number().int().min(0)

export const itemKindSchema = z.enum(ITEM_KINDS)

/** What every read says beside its items. */
export const readShape = {
  root: z.string().describe("The desk's folder, as an absolute path; every other path is relative to it."),
  unread: z.array(z.string()).describe("Folders that could not be read or were not reached, the first ones by name."),
  unread_total: countSchema.describe("How many folders could not be read or were not reached."),
  limit_reached: z
    .literal(true)
    .optional()
    .describe("The call stopped at what it may look through: items can be missing, and numbers can be too small."),
}

/** What every read says of any item. */
export const itemFields = {
  bytes: countSchema.describe("The size of everything in it."),
  files: countSchema.describe("The number of everything in it that is no folder."),
  holds_instructions: z
    .literal(true)
    .optional()
    .describe("It holds files that harnesses take for instructions or settings, whoever wrote them."),
}

/** What every list's totals say of the items that matched. */
export const totalFields = {
  files: countSchema.describe("The number of everything in them that is no folder."),
  bytes: countSchema.describe("The size of everything in them."),
  holds_instructions: countSchema.describe("How many of them are marked holds_instructions."),
  incomplete: countSchema.describe("How many of them are marked incomplete."),
}

export const nextCursorField = z
  .string()
  .optional()
  .describe("list: gives the next page, there only when there is one.")

export const limitArg = z.number().int().min(1).max(MAX_PAGE_ROWS).optional().describe("list: the most rows of a page.")

export function cursorArg(description: string) {
  return z.string().optional().describe(description)
}

export function daysArg(description: string) {
  return z.number().int().min(1).max(MAX_DAYS).optional().describe(description)
}

/** The number of days a call applies: its own, else the one of the setting. */
export function daysThatApply(
  asked: number | undefined,
  options: ToolOptions | undefined,
  setting: string,
): number | null {
  const set = options?.[setting]
  return asked ?? (typeof set === "number" ? set : null)
}

/** The whole days since a time, none for one that is still to come. */
export function daysSince(time: number, now: number): number {
  return Math.max(0, Math.floor((now - time) / DAY_MS))
}

/** Whether something in an item was not read, so that its numbers can be too small. */
export function isIncomplete({ unread, ended }: Measure): boolean {
  return ended || unread.total > 0
}

/** The marks that a row of any item ends with. */
export function marksOf(measured: Measure) {
  return {
    ...(measured.instructions.total > 0 && { holds_instructions: true as const }),
    ...(isIncomplete(measured) && { incomplete: true as const }),
  }
}

/**
 * The entries from the start of a list whose paths fit into `most` bytes
 * together, so that what falls away is the end of the order it is kept in. They
 * count as an answer writes them, in which a control character takes six.
 */
export function withinPathBytes<T extends string | { path: string }>(
  entries: readonly T[],
  most = MAX_LIST_PATH_BYTES,
): T[] {
  let bytes = 0
  const end = entries.findIndex((entry) => {
    bytes += Buffer.byteLength(JSON.stringify(typeof entry === "string" ? entry : entry.path))
    return bytes > most
  })
  return entries.slice(0, end < 0 ? entries.length : end)
}

/** The path from the desk's root of what a measure names by its path in an item. */
export function pathIn(item: string, path: string): string {
  return path === "." ? item : `${item}/${path}`
}
