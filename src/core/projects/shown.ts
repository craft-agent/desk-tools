import { z } from "zod"
import { audienceSchema } from "../layout/schema"
import type { KnownProject } from "./known"
import { PROJECT_STATUSES, RECORD_PROBLEM_KINDS, type RecordProblem } from "./record"

const RECORD_STATES = ["there", "none", "broken"] as const

const problemSchema = z.object({
  kind: z.enum(RECORD_PROBLEM_KINDS),
  where: z.string().optional().describe("The place in the file, absent for the file as a whole."),
  detail: z.string(),
})

/** What both methods say of a project. */
export const projectSchema = z.object({
  path: z.string().describe("From the desk's root."),
  audience: audienceSchema.describe("Who may see the project, its name included."),
  has_folder: z.boolean().describe("False for a project that has a record and no folder on the desk."),
  record: z.enum(RECORD_STATES),
  names: z.array(z.string()).optional().describe("The other names that the record gives the project."),
  summary: z.string().optional(),
  status: z.enum(PROJECT_STATUSES).optional(),
  organization: z.string().optional(),
  problems: z.array(problemSchema).optional().describe("Where a broken record is wrong."),
})

type Shown = z.infer<typeof projectSchema>

/** A problem of a record as a result and an error give it. */
export function problemOf({ kind, where, detail }: RecordProblem) {
  return { kind, ...(where !== "" && { where }), detail }
}

export function showProject({ path, audience, folder, record }: KnownProject): Shown {
  const shown = { path, audience, has_folder: folder !== undefined }
  const reading = record?.reading
  if (reading === undefined) return { ...shown, record: "none" }
  if (reading.state === "broken") return { ...shown, record: "broken", problems: reading.problems.map(problemOf) }
  const { names, summary, status, organization } = reading.record
  return {
    ...shown,
    record: "there",
    ...(names.length > 0 && { names: [...names] }),
    ...(summary !== undefined && { summary }),
    status,
    ...(organization !== undefined && { organization }),
  }
}
