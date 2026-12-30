import { z } from "zod"
import { countSchema, itemKindSchema, pathIn, withinPathBytes } from "../items/fields"
import type { Measure } from "../items/walk"
import { AUDIENCES } from "../layout/audience"
import type { Replaced } from "../moves/move"
import type { Made } from "../writes/destination"

/** What the arguments of a filing tool say of an item in the tool's own words. */
export type ItemWords = { from: string; to: string; wider_audience: string }

export function itemSchema({ from, to, wider_audience }: ItemWords) {
  return z.strictObject({
    from: z.string().describe(from),
    to: z.string().describe(to),
    replace: z
      .literal(true)
      .optional()
      .describe("A file lies at `to` by now and goes into the trash, so that this one takes its place."),
    wider_audience: z.enum(AUDIENCES).optional().describe(wider_audience),
    instruction_files: z
      .literal(true)
      .optional()
      .describe("It holds files that harnesses take for instructions where it comes to lie, and the person was told."),
  })
}

/** An item of a call, as the arguments of a filing tool give it. */
export type Asked = z.output<ReturnType<typeof itemSchema>>

export const movedSchema = z.object({
  from: z.string().describe("Where it lay, from the desk's root."),
  path: z.string().describe("Where it lies now, from the desk's root."),
  kind: itemKindSchema.describe("What it is."),
  bytes: countSchema.describe("The size of everything in it."),
  files: countSchema.describe("The number of everything in it that is no folder."),
  replaced: z
    .string()
    .optional()
    .describe("The entry that the file which lay there went to; a restore brings it back."),
  made: z.array(z.string()).optional().describe("The folders on the way that were made."),
  links_cut: z
    .array(z.string())
    .optional()
    .describe("Links that no longer lead where they did, by their new paths, the first ones by name."),
  links_cut_total: countSchema.optional().describe("How many links no longer lead where they did."),
  newer: z
    .string()
    .optional()
    .describe("Where a file lies that another program saved under the old name meanwhile; it was not moved."),
})

export const totalsSchema = z
  .object({
    items: countSchema.describe("How many items were moved."),
    files: countSchema.describe("The number of everything in them that is no folder."),
    bytes: countSchema.describe("The size of everything in them."),
  })
  .describe("The sums over what was moved.")

export const errorsSchema = z
  .record(z.string(), z.string())
  .optional()
  .describe("What was not moved and why, by `from`.")

/** An item that moved, as the checks found it: `path` is where it lay. */
type MovedFrom = { path: string; measured: Measure; destination: { path: string } }

/** What the result says of an item that was moved. */
export function movedItem({ path: from, measured, destination: { path } }: MovedFrom, made: Made[], moved: Replaced) {
  const { kind, bytes, files, linksCut } = measured
  const { replaced, newer } = moved
  return {
    from,
    path,
    kind,
    bytes,
    files,
    ...(replaced !== undefined && { replaced }),
    ...(made.length > 0 && { made: made.map((folder) => folder.path) }),
    ...(linksCut.total > 0 && {
      links_cut: withinPathBytes(linksCut.items.map((inItem) => pathIn(path, inItem))),
      links_cut_total: linksCut.total,
    }),
    ...(newer !== undefined && { newer }),
  }
}
