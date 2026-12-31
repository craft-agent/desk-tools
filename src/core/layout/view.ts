import { isDeepStrictEqual } from "node:util"
import { z } from "zod"
import { findProject } from "../projects/find"
import type { ProjectForm } from "./check"
import { leftOut, listProjects, type AreaProjects, type Desk, type Project } from "./desk"
import type { LayoutArea } from "./folders"
import { GUIDE_STATES, guideState } from "./guide"
import { audienceSchema } from "./schema"

/** What the view shows of one area: the area and the projects of it that are shown. */
type ShownArea = Pick<AreaProjects, "area" | "projects" | "unreadable">

const guideSchema = z
  .enum(GUIDE_STATES)
  .describe(
    'The guide here: "there", read it before you work in this place; "none", there is none; "refused", something of its name is no guide or leads where none may lie, so do not read it and tell the person; "unreadable", it cannot be looked at, so tell the person before you work here.',
  )

const formShape = {
  kept: z.array(z.string()).describe("The folders of a project whose files stay."),
  required: z.array(z.string()).describe("The kept folders, and the guide by its name, that a project has to have."),
  other: z.array(z.string()).describe("Further names that a project may hold, which no tool touches."),
}

const projectSchema = z.object({
  path: z.string().describe("The project's folder, from the desk's root."),
  audience: audienceSchema.describe("Who may see what lies in the project, its name included."),
  guide: guideSchema,
  form: z
    .object({
      ...formShape,
      free: z.boolean().describe("Whether the project keeps a form of its own, so that nothing is held against it."),
    })
    .optional()
    .describe("The project's form, there only where it differs from its area's."),
})

const areaSchema = z.object({
  name: z.string().describe("The area's folder at the desk's root."),
  audience: audienceSchema.describe("Who may see what lies in the area; a project without a mark of its own takes it."),
  guide: guideSchema,
  form: z
    .object({
      ...formShape,
      free: z
        .literal(true)
        .optional()
        .describe("The layout gives no form here, so it says nothing of what these projects hold."),
    })
    .describe("What a project of the area holds, where the project has no form of its own."),
  projects: z.array(projectSchema).describe("The projects of the area that this harness may see, sorted by name."),
  unreadable: z
    .literal(true)
    .optional()
    .describe("Set when the area is there and cannot be listed, so that its projects are not known."),
})

export const viewSchema = z.object({
  root: z.string().describe("The desk's folder, as an absolute path; every other path is relative to it."),
  guide_file: z.string().describe("The name of a guide, the file of instructions for a place on the desk."),
  guide: guideSchema,
  drafts: z
    .object({
      folder: z.string().describe("The name of a drafts folder, at the root and in every project."),
      audience: audienceSchema
        .optional()
        .describe("Who may see what lies in the drafts at the root, there only when the whole desk is asked for."),
    })
    .describe("The drafts folders."),
  inbox: z
    .object({
      folder: z.string().describe("The name of the inbox, at the root."),
      audience: audienceSchema.describe("Who may see what lies in the inbox."),
    })
    .optional()
    .describe("Where incoming files wait, there only when the whole desk is asked for."),
  trash: z
    .object({ folder: z.string().describe("The name of a trash folder.") })
    .describe("Where discarded items lie."),
  records: z
    .object({ folder: z.string().describe("The name of the folder of the records, at the root.") })
    .optional()
    .describe(
      "Where the records of projects lie, there only when the whole desk is asked for and the layout names a folder for them.",
    ),
  clone_links: z
    .object({ folder: z.string().describe("The name of the folder of the links, in a project.") })
    .optional()
    .describe("The folder in each project that holds links to its clones, there only when the layout names one."),
  areas: z.array(areaSchema).describe("The areas with something to show this harness, in the layout's order."),
  left_out: z
    .array(z.string())
    .optional()
    .describe(
      "The areas, inbox and drafts folder with something closed to this harness, there only when the whole desk is asked for.",
    ),
})

/** The areas with something to show: those the caller sees as a whole, and those with a project that it sees. */
export function shownAreas(desk: Desk, listed: readonly AreaProjects[]): AreaProjects[] {
  return listed.filter(({ area, projects }) => desk.sight.area(area) || projects.length > 0)
}

function formLists({ kept, required, other }: ProjectForm) {
  return { kept: [...kept], required: [...required], other: [...other] }
}

async function projectView(
  desk: Desk,
  area: LayoutArea,
  { path, dir, audience, form }: Project,
  signal: AbortSignal | undefined,
) {
  const own = !isDeepStrictEqual(form, area.form)
  return {
    path,
    audience,
    guide: await guideState(desk, dir, signal),
    ...(own && { form: { ...formLists(form), free: form.free } }),
  }
}

async function areaView(desk: Desk, { area, projects, unreadable }: ShownArea, signal: AbortSignal | undefined) {
  return {
    name: area.name,
    audience: area.audience,
    guide: await guideState(desk, area.path, signal),
    form: { ...formLists(area.form), ...(area.form.free && { free: true as const }) },
    projects: await Promise.all(projects.map((project) => projectView(desk, area, project, signal))),
    ...(unreadable && { unreadable: true as const }),
  }
}

/** A project's area with that project alone in it, for a call that names one. */
export function projectAlone({ layout }: Desk, project: Project): ShownArea {
  const area = layout.areas.find((candidate) => candidate.name === project.area)!
  return { area, projects: [project], unreadable: false }
}

/**
 * The areas a call shows and, when the whole desk is asked for, where it says
 * that something was left out: an empty list would say that nothing is closed.
 */
async function selection(
  desk: Desk,
  project: string | undefined,
  signal: AbortSignal | undefined,
): Promise<{ areas: ShownArea[]; left_out?: string[] }> {
  if (project !== undefined) return { areas: [projectAlone(desk, await findProject(desk, project, signal))] }
  const listed = await listProjects(desk, signal)
  return { areas: shownAreas(desk, listed), left_out: leftOut(desk, listed) }
}

/**
 * The desk as this caller may see it. One project is shown without what holds
 * for the desk's root alone: an audience there reads as the project's own.
 */
export async function viewDesk(desk: Desk, project: string | undefined, signal: AbortSignal | undefined) {
  const { root, guide, folders, audiences } = desk.layout
  const { areas, left_out } = await selection(desk, project, signal)
  const whole = project === undefined
  return {
    root,
    guide_file: guide,
    guide: await guideState(desk, root, signal),
    drafts: { folder: folders.drafts, ...(whole && { audience: audiences.drafts }) },
    ...(whole && { inbox: { folder: folders.inbox, audience: audiences.inbox } }),
    trash: { folder: folders.trash },
    ...(whole && folders.records !== undefined && { records: { folder: folders.records } }),
    ...(whole && folders.cloneLinks !== undefined && { clone_links: { folder: folders.cloneLinks } }),
    areas: await Promise.all(areas.map((area) => areaView(desk, area, signal))),
    ...(left_out && { left_out }),
  }
}
