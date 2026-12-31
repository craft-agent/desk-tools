import { z } from "zod"
import { countSchema } from "../items/fields"
import { AUDIENCE_SEEN_BY } from "../layout/audience"
import { openDesk } from "../layout/desk"
import type { ToolContext } from "../tool"
import { findKnownProject } from "./find"
import { knownProjects, recordOf, type KnownProject } from "./known"
import { linkSchema } from "./record"
import { namedElsewhere } from "./repositories"
import { projectSchema, showProject } from "./shown"
import { clonesShape, viewedClones } from "./view-clones"

const MAX_SHOWN_ELSEWHERE = 200

export const viewedSchema = projectSchema.extend({
  seen_by: z.string().describe("Who that audience is."),
  record_file: z.string().optional().describe("The record's file, from the desk's root, broken or not."),
  links: z.array(linkSchema).optional(),
  other_keys: z
    .array(z.string())
    .optional()
    .describe("Keys in the record that no tool knows: the person's own, or misspelt ones."),
})

/** What `view` gives beside what both methods do. */
export const viewedShape = {
  project: viewedSchema.optional().describe("view: the project."),
  repositories_elsewhere: z
    .array(z.object({ repository: z.string(), project: z.string() }))
    .optional()
    .describe(
      "view: what other projects have of an owner that this one names, since they name it more exactly, with the path of each project.",
    ),
  repositories_elsewhere_total: countSchema.optional().describe("view: how many such repositories there are."),
  ...clonesShape,
}

/** A project as `view` gives it. */
export function viewedProject(project: KnownProject) {
  const { links = [], otherKeys = [] } = recordOf(project) ?? {}
  return {
    ...showProject(project),
    seen_by: AUDIENCE_SEEN_BY[project.audience],
    ...(project.record && { record_file: project.record.file }),
    ...(links.length > 0 && { links: [...links] }),
    ...(otherKeys.length > 0 && { other_keys: [...otherKeys] }),
  }
}

export async function viewProject(name: string, ctx: ToolContext, initCommand: string) {
  const desk = await openDesk(ctx, initCommand)
  const known = await knownProjects(desk, ctx.signal)
  const project = findKnownProject(known, name)
  const clones = await viewedClones(desk, known, project, ctx.signal)
  const elsewhere = namedElsewhere(known.projects, project)
  return {
    root: desk.layout.root,
    project: viewedProject(project),
    ...(elsewhere.length > 0 && {
      repositories_elsewhere: elsewhere.slice(0, MAX_SHOWN_ELSEWHERE),
      repositories_elsewhere_total: elsewhere.length,
    }),
    ...clones,
  }
}
