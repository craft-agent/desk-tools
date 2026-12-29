import { z } from "zod"
import { countSchema, daysSince, isIncomplete, itemFields, itemKindSchema, marksOf, readShape } from "../items/fields"
import type { Measure } from "../items/walk"
import type { DraftEntry } from "./places"

/** What both methods say of a draft. */
export const draftSchema = z.object({
  path: z.string().describe("The draft, from the desk's root."),
  project: z.string().nullable().describe("The path of its project, or null for a draft at the root."),
  kind: itemKindSchema.describe("What lies there; a draft is a folder."),
  started: z.string().nullable().describe("The day its job started, from its name, or null."),
  idle_days: countSchema.describe("The whole days since its newest file changed."),
  bytes: itemFields.bytes,
  files: itemFields.files,
  idle: z.literal(true).optional().describe("It has been without a change for as many days as idle_after_days."),
  misnamed: z.literal(true).optional().describe("It is no folder, or its name is not <YYYYMMDD>-<name>."),
  holds_instructions: itemFields.holds_instructions,
  incomplete: z
    .literal(true)
    .optional()
    .describe("Something in it was not read, so bytes and files can be too small, and it may be younger."),
})

export type Draft = z.infer<typeof draftSchema>

/** What both methods say beside their drafts. */
export const resultShape = {
  root: readShape.root,
  idle_after_days: z
    .number()
    .int()
    .nullable()
    .describe("After how many days without a change a draft is marked idle; null when no number applies."),
  unread: readShape.unread,
  unread_total: readShape.unread_total,
  limit_reached: readShape.limit_reached,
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
  measured: Measure,
  now: number,
  idleAfter: number | null,
): Draft {
  const { kind, bytes, files, newest } = measured
  const idleDays = daysSince(newest, now)
  return {
    path,
    project,
    kind,
    started: draft?.started ?? null,
    idle_days: idleDays,
    bytes,
    files,
    ...(idleAfter !== null && !isIncomplete(measured) && idleDays >= idleAfter && { idle: true as const }),
    ...((kind !== "folder" || draft === undefined) && { misnamed: true as const }),
    ...marksOf(measured),
  }
}
