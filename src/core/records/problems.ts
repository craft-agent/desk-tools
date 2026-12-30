import { z } from "zod"

export const RECORD_PROBLEM_KINDS = [
  "unreadable",
  "too_large",
  "not_text",
  "not_json",
  "same_key",
  "unknown_version",
  "wrong_value",
] as const

type RecordProblemKind = (typeof RECORD_PROBLEM_KINDS)[number]

/** One thing that is wrong with a record, for a person: `detail` is one sentence. */
export type RecordProblem = {
  kind: RecordProblemKind
  /** The place in the file, such as `links[0].url`; empty for the file as a whole. */
  where: string
  detail: string
}

export const problemSchema = z.object({
  kind: z.enum(RECORD_PROBLEM_KINDS),
  where: z.string().optional().describe("The place in the file, absent for the file as a whole."),
  detail: z.string(),
})

export function problemOf({ kind, where, detail }: RecordProblem) {
  return { kind, ...(where !== "" && { where }), detail }
}
