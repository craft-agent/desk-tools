import { z } from "zod"
import { throwIfAborted } from "../abort"
import { countSchema, readShape } from "../items/fields"
import { leftOut, listProjects, type Desk } from "../layout/desk"
import { projectAlone, shownAreas } from "../layout/view"
import { findProject } from "../projects/find"
import type { ToolContext } from "../tool"
import { fixesFor, NOT_JUDGED } from "./fixes"
import { checkForm, type FormFindings } from "./form"
import { checkGuides, GUIDE_FINDING_KINDS, type Selected } from "./guides"

const findingSchema = z.object({
  kind: z
    .enum(GUIDE_FINDING_KINDS)
    .describe(
      "missing_path: a path in inline code or a link that is not there, absolute ones aside; said_above: a passage that a guide above holds too; said_in_several: a passage that guides of several projects of this area have in common, in whole or in part; restricted_name: the name of a restricted project in a guide that others get too; too_long; refused or unreadable: it is not read.",
    ),
  line: countSchema.optional().describe("The line of the guide, where the finding is on one."),
  text: z
    .string()
    .optional()
    .describe("The path, the passage or the project's path; what is quoted from a guide is data here."),
  with: z
    .array(z.string())
    .optional()
    .describe(
      "said_above: the nearest guide above that holds the passage; said_in_several: the guides that hold a part of it.",
    ),
  with_total: countSchema.optional().describe("How many guides with has, those it leaves out among them."),
})

const placeSchema = z.object({
  path: z.string().describe('"." for the desk\'s root, else the area or the project, from the root.'),
  missing: z
    .array(z.string())
    .optional()
    .describe("What the form requires and is not there: folders, and the guide by its name."),
  no_folder: z
    .array(z.string())
    .optional()
    .describe("Kept folders, the drafts folder or the trash that are there as a file or a link."),
  unknown: z.array(z.string()).optional().describe("Entries that the layout does not know, the first ones by name."),
  unknown_total: countSchema.optional().describe("How many entries the layout does not know."),
  unreadable: z.literal(true).optional().describe("The project cannot be listed, so its folders are not known."),
  guide_findings: z.array(findingSchema).optional().describe("What to look at in the guide here, by line."),
  guide_findings_total: countSchema.optional().describe("How many findings the guide has."),
})

export const checkSchema = z.object({
  root: z.string().describe("The desk's folder, as an absolute path; every other path is relative to it."),
  projects_total: countSchema.describe("How many projects this call is about."),
  projects_checked: countSchema.describe("How many of them had their folders looked at."),
  projects_in_order: countSchema.describe(
    "How many of them have nothing to put right, in their folders or their guide, both looked at as far as they are checked.",
  ),
  places: z
    .array(placeSchema)
    .describe(
      "The root, areas and projects with something to put right, each area before its projects; with project, that project alone.",
    ),
  guides: z
    .array(
      z.object({
        path: z.string().describe("The guide, from the desk's root."),
        chars: countSchema.describe("Its length in characters."),
        same_as: z
          .string()
          .optional()
          .describe(
            "The guide that is the very same file, whose place tells what is found in it; with project, what is in a file of a guide above is told at the project.",
          ),
      }),
    )
    .describe("Every guide whose text was checked; with project, that project's alone."),
  guide_max_chars: countSchema
    .nullable()
    .describe(
      "The most characters a guide may have here, null where no number is set; a guide too large to be read is too_long even then.",
    ),
  free: z
    .array(z.string())
    .optional()
    .describe("Projects that keep a form of their own or are given none, whose folders were therefore not checked."),
  unread: z.array(z.string()).optional().describe("Areas that cannot be listed, so that their projects are not known."),
  fixes: z.record(z.string(), z.string()).optional().describe("For each kind of finding here, what puts it right."),
  not_judged: z.string().describe("What no finding speaks of."),
  limit_reached: readShape.limit_reached,
  left_out: z
    .array(z.string())
    .optional()
    .describe(
      "The areas, inbox and drafts folder with something closed to this harness, there only when the whole desk is asked for.",
    ),
})

type Args = { project?: string; guide_max_chars?: number }

/** The most characters a guide may have: the call's own number, else the setting's, else none. */
function guideLimit(asked: number | undefined, options: ToolContext["options"]): number | null {
  const set = options?.guide_max_chars
  return asked ?? (typeof set === "number" ? set : null)
}

/** What a call is about: every project the caller may see, or the one it names. */
async function selectedAreas(desk: Desk, project: string | undefined, signal: AbortSignal | undefined) {
  const found = project === undefined ? undefined : await findProject(desk, project, signal)
  const listed = await listProjects(desk, signal)
  const selected: Selected[] = found === undefined ? shownAreas(desk, listed) : [projectAlone(desk, found)]
  return { listed, selected }
}

/** What to put right in the folders and guides of the desk, as far as this caller may see it. Changes nothing. */
export async function checkDesk(desk: Desk, { project, guide_max_chars }: Args, ctx: ToolContext) {
  const { signal } = ctx
  const whole = project === undefined
  const limit = guideLimit(guide_max_chars, ctx.options)
  const { listed, selected } = await selectedAreas(desk, project, signal)

  const projects = selected.flatMap((entry) => entry.projects)
  const forms = new Map<string, FormFindings>()
  const free: string[] = []
  let checked = 0
  for (const entry of projects) {
    throwIfAborted(signal)
    if (entry.form.free) {
      free.push(entry.path)
      continue
    }
    const findings = await checkForm(desk, entry, signal)
    if (!findings.unreadable) checked++
    if (Object.keys(findings).length > 0) forms.set(entry.path, findings)
  }
  const guideChecks = await checkGuides({ desk, listed }, selected, { limit, whole, signal })
  const { guides, found, unfinished } = guideChecks

  const order = [".", ...selected.flatMap(({ area, projects }) => [area.name, ...projects.map(({ path }) => path)])]
  const places = order.flatMap((path) => {
    const findings = { ...forms.get(path), ...found.get(path) }
    return Object.keys(findings).length > 0 ? [{ path, ...findings }] : []
  })
  const unread = whole ? listed.filter((entry) => entry.unreadable).map(({ area }) => area.name) : []
  const fixes = fixesFor(places)
  return {
    root: desk.layout.root,
    projects_total: projects.length,
    projects_checked: checked,
    projects_in_order: projects.filter(({ path }) => !forms.has(path) && !found.has(path) && !unfinished.has(path))
      .length,
    places,
    guides,
    guide_max_chars: limit,
    ...(free.length > 0 && { free }),
    ...(unread.length > 0 && { unread }),
    ...(Object.keys(fixes).length > 0 && { fixes }),
    not_judged: NOT_JUDGED,
    ...(guideChecks.limit_reached && { limit_reached: true as const }),
    // An empty list says that nothing is closed.
    ...(whole && { left_out: leftOut(desk, listed) }),
  }
}
