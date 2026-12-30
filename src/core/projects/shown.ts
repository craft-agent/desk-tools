import { z } from "zod"
import { audienceSchema } from "../layout/schema"
import { problemOf, problemSchema } from "../records/problems"
import type { KnownProject } from "./known"
import { PROJECT_STATUSES, writtenEntry } from "./record"

const RECORD_STATES = ["there", "none", "broken"] as const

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
  repositories: z
    .array(z.string())
    .optional()
    .describe(
      "The repositories that the record names, by address: one for a single repository, one for all below an owner, with ! in front for one that is left out.",
    ),
  problems: z.array(problemSchema).optional().describe("Where a broken record is wrong."),
})

type Shown = z.infer<typeof projectSchema>

export function showProject({ path, audience, folder, record }: KnownProject): Shown {
  const shown = { path, audience, has_folder: folder !== undefined }
  const reading = record?.reading
  if (reading === undefined) return { ...shown, record: "none" }
  if (reading.state === "broken") return { ...shown, record: "broken", problems: reading.problems.map(problemOf) }
  const { names, summary, status, organization, repositories } = reading.record
  return {
    ...shown,
    record: "there",
    ...(names.length > 0 && { names: [...names] }),
    ...(summary !== undefined && { summary }),
    status,
    ...(organization !== undefined && { organization }),
    ...(repositories.length > 0 && { repositories: repositories.map(writtenEntry) }),
  }
}
