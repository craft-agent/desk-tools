import { z } from "zod"

/** How an argument that brings repositories says what an address stands for. */
export const REPOSITORY_FORMS =
  "github.com/acme/shop for one, github.com/acme for every one that the owner has or will have, and !github.com/acme/old-site for one that is left out."

/** A link as a call gives it; what a record can hold is judged afterwards. */
export const givenLinkSchema = z.strictObject({ url: z.string(), title: z.string().optional() })

export const sharedNameArgument = z
  .boolean()
  .optional()
  .describe(
    "Another project has one of these names too, and the person wants it so: neither is then found by that name alone.",
  )
