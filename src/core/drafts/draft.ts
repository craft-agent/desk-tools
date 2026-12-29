import { z } from "zod"
import { ITEM_KINDS } from "../items/kind"
import type { Measure } from "../items/walk"
import type { ToolOptions } from "../tool"
import type { DraftEntry } from "./places"

const DAY_MS = 24 * 60 * 60 * 1000

export const countSchema = z.number().int().min(0)

export const itemKindSchema = z.enum(ITEM_KINDS)

/** What both methods say of a draft. */
export const draftSchema = z.object({
  path: z.string().describe("The draft, from the desk's root."),
  project: z.string().nullable().describe("The path of its project, or null for a draft at the root."),
  kind: itemKindSchema.describe("What lies there; a draft is a folder."),
  started: z.string().nullable().describe("The day its job started, from its name, or null."),
  idle_days: countSchema.describe("The whole days since its newest file changed."),
  bytes: countSchema.describe("The size of everything in it."),
  files: countSchema.describe("The number of everything in it that is no folder."),
  idle: z.literal(true).optional().describe("It has been without a change for as many days as idle_after_days."),
  misnamed: z.literal(true).optional().describe("It is no folder, or its name is not <YYYYMMDD>-<name>."),
  holds_instructions: z
    .literal(true)
    .optional()
    .describe("It holds files that harnesses take for instructions or settings, whoever wrote them."),
  incomplete: z
    .literal(true)
    .optional()
    .describe("Something in it was not read, so bytes and files can be too small, and it may be younger."),
})

export type Draft = z.infer<typeof draftSchema>

/** What both methods say beside their drafts. */
export const resultShape = {
  root: z.string().describe("The desk's folder, as an absolute path; every other path is relative to it."),
  idle_after_days: z
    .number()
    .int()
    .nullable()
    .describe("After how many days without a change a draft is marked idle; null when no number applies."),
  unread: z.array(z.string()).describe("Folders that could not be read, the first ones by name."),
  unread_total: countSchema.describe("How many folders could not be read."),
  limit_reached: z
    .literal(true)
    .optional()
    .describe("The call stopped at what it may look through, so the numbers are too small."),
}

/** The number of days a call applies: its own, else the setting's. */
export function idleAfterDays(asked: number | undefined, options: ToolOptions | undefined): number | null {
  const set = options?.draft_idle_days
  return asked ?? (typeof set === "number" ? set : null)
}

/** The path from the desk's root of what a measure names by its path in a draft. */
export function pathIn(draft: string, path: string): string {
  return path === "." ? draft : `${draft}/${path}`
}

/** The latest and earliest times a Date can hold, in milliseconds from 1970. */
const MAX_DATE_MS = 8.64e15

/** A time of a file as ISO text; one beyond what a Date holds is given as the nearest that it does. */
export function isoTime(time: number): string {
  return new Date(Math.min(Math.max(time, -MAX_DATE_MS), MAX_DATE_MS)).toISOString()
}

/** An incomplete draft is never idle: what was not read may be what changed last. */
export function describeDraft(
  { path, project, draft }: DraftEntry,
  { kind, bytes, files, newest, instructions, unread, ended }: Measure,
  now: number,
  idleAfter: number | null,
): Draft {
  const idleDays = Math.max(0, Math.floor((now - newest) / DAY_MS))
  const incomplete = ended || unread.total > 0
  return {
    path,
    project,
    kind,
    started: draft?.started ?? null,
    idle_days: idleDays,
    bytes,
    files,
    ...(idleAfter !== null && !incomplete && idleDays >= idleAfter && { idle: true as const }),
    ...((kind !== "folder" || draft === undefined) && { misnamed: true as const }),
    ...(instructions.total > 0 && { holds_instructions: true as const }),
    ...(incomplete && { incomplete: true as const }),
  }
}
