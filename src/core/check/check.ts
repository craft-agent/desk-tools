import { z } from "zod"
import { throwIfAborted } from "../abort"
import { countSchema } from "../items/fields"
import { findProject, leftOut, listProjects, type Desk } from "../layout/desk"
import type { ToolContext } from "../tool"
import { fixesFor } from "./fixes"
import { checkForm, type FormFindings } from "./form"

const placeSchema = z.object({
  path: z.string().describe("The project's folder, from the desk's root."),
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
})

export const checkSchema = z.object({
  root: z.string().describe("The desk's folder, as an absolute path; every other path is relative to it."),
  projects_total: countSchema.describe("How many projects this call is about."),
  projects_checked: countSchema.describe("How many of them had their folders looked at."),
  projects_in_order: countSchema.describe("How many of them have nothing to put right in their folders."),
  places: z
    .array(placeSchema)
    .describe("The projects with something to put right, area by area; with project, that project alone."),
  free: z
    .array(z.string())
    .optional()
    .describe("Projects that keep a form of their own or are given none, whose folders were therefore not checked."),
  unread: z.array(z.string()).optional().describe("Areas that cannot be listed, so that their projects are not known."),
  fixes: z.record(z.string(), z.string()).optional().describe("For each kind of finding here, what puts it right."),
  left_out: z
    .array(z.string())
    .optional()
    .describe(
      "The areas, inbox and drafts folder with something closed to this harness, there only when the whole desk is asked for.",
    ),
})

type Args = { project?: string }

/** What to put right in the folders of the projects, as far as this caller may see them. Changes nothing. */
export async function checkDesk(desk: Desk, { project }: Args, ctx: ToolContext) {
  const { signal } = ctx
  const whole = project === undefined
  const found = project === undefined ? undefined : await findProject(desk, project, signal)
  const listed = await listProjects(desk, signal)
  const projects = found === undefined ? listed.flatMap((entry) => entry.projects) : [found]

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

  const places = [...forms].map(([path, findings]) => ({ path, ...findings }))
  const unread = whole ? listed.filter((entry) => entry.unreadable).map(({ area }) => area.name) : []
  const fixes = fixesFor(places)
  return {
    root: desk.layout.root,
    projects_total: projects.length,
    projects_checked: checked,
    projects_in_order: projects.filter(({ path }) => !forms.has(path)).length,
    places,
    ...(free.length > 0 && { free }),
    ...(unread.length > 0 && { unread }),
    ...(Object.keys(fixes).length > 0 && { fixes }),
    // An empty list says that nothing is closed.
    ...(whole && { left_out: leftOut(desk, listed) }),
  }
}
