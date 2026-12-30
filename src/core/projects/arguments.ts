import { z } from "zod"

/** A link as a call gives it; what a record can hold is judged afterwards. */
export const givenLinkSchema = z.strictObject({ url: z.string(), title: z.string().optional() })

export const sharedNameArgument = z
  .boolean()
  .optional()
  .describe(
    "Another project has one of these names too, and the person wants it so: neither is then found by that name alone.",
  )
