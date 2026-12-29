import { z } from "zod"
import { countSchema, daysSince, isIncomplete, itemFields, itemKindSchema, marksOf, readShape } from "../items/fields"
import type { Measure } from "../items/walk"
import type { InboxItem } from "./places"

/** What both methods say of an item. */
export const itemSchema = z.object({
  path: z.string().describe("The item, from the desk's root."),
  source: z.string().nullable().describe("The name of its source's folder, or null for one that lies loose."),
  kind: itemKindSchema.describe("What lies there."),
  wait_days: countSchema.describe("The whole days since its oldest file changed."),
  bytes: itemFields.bytes,
  files: itemFields.files,
  overdue: z.literal(true).optional().describe("It has waited for as many days as overdue_after_days."),
  holds_instructions: itemFields.holds_instructions,
  incomplete: z
    .literal(true)
    .optional()
    .describe(
      "Something in it was not read, so bytes and files can be too small, and it may have waited longer; where no file was read, it may also have waited less.",
    ),
})

export type Item = z.infer<typeof itemSchema>

/** What both methods say beside their items. */
export const resultShape = {
  root: readShape.root,
  overdue_after_days: z
    .number()
    .int()
    .nullable()
    .describe("After how many days of waiting an item is marked overdue; null when no number applies."),
  unread: readShape.unread,
  unread_total: readShape.unread_total,
  limit_reached: readShape.limit_reached,
}

/**
 * An incomplete item can be overdue, since what was not read can only make it
 * older, but not one of which no file was read: its time is then the folder's
 * own, and its files can be newer.
 */
export function describeItem(
  { path, source }: InboxItem,
  measured: Measure,
  now: number,
  overdueAfter: number | null,
): Item {
  const { kind, bytes, files, oldest } = measured
  const waitDays = daysSince(oldest, now)
  const timeOfFiles = !isIncomplete(measured) || files > 0
  return {
    path,
    source,
    kind,
    wait_days: waitDays,
    bytes,
    files,
    ...(overdueAfter !== null && timeOfFiles && waitDays >= overdueAfter && { overdue: true as const }),
    ...marksOf(measured),
  }
}
