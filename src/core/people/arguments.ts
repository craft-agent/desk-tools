import { z } from "zod"

/** A project of a person as a call gives it, by any of its names; what a record can hold is judged afterwards. */
export const givenProjectSchema = z.strictObject({
  project: z.string(),
  roles: z.array(z.string()).optional(),
  note: z.string().optional(),
})

export type GivenProject = z.infer<typeof givenProjectSchema>

export const givenHandlesSchema = z.record(z.string(), z.array(z.string()))

/** What a call that gives notes is told to write in them. */
export const NOTES_DESCRIPTION =
  "What helps to answer the person, each a sentence: who they are to your person, or the tone they like. No password, nobody else's name, and no project that some of your agents may not know of."

export const anotherPersonArgument = z
  .boolean()
  .optional()
  .describe(
    "Somebody else is recorded with one of these names or handles, as a refusal has said, and your person says that these are two people.",
  )
