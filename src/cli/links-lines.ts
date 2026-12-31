import type { LinksOrder } from "../core/links/order"
import { visible } from "../entry/visible"
import { closedLines, counted, listed } from "./lines"

type OrderedProject = LinksOrder["projects"][number]

export type LinkLinesOptions = {
  check: boolean
  /** Only the projects in which something was made, replaced, taken away or failed, and nothing else. */
  quiet: boolean
}

const hasChanges = ({ made, replaced, taken_away, failed }: OrderedProject) =>
  [made, replaced, taken_away, failed].some((list) => list.length > 0)

/** What the header of a project counts, the changes in the words of what is done or would be. */
function summary({ made, replaced, taken_away, failed }: OrderedProject, check: boolean): string {
  const would = check ? "would be " : ""
  const counts = [
    [made.length, `${would}made`],
    [replaced.length, `${would}replaced`],
    [taken_away.length, `${would}taken away`],
    [failed.length, "failed"],
  ] as const
  const said = counts.flatMap(([count, what]) => (count > 0 ? [`${count} ${what}`] : []))
  if (said.length > 0) return said.join(", ")
  return check ? "nothing would change" : "nothing changed"
}

/** What has the name of a link that is wanted, in words. */
function holder({ by, leads_to }: OrderedProject["taken"][number]): string {
  if (leads_to !== undefined) return `a link to ${visible(leads_to)}, where no clone was found,`
  return by === "file" || by === "folder" ? `a ${by}` : "something else"
}

function elsewhereLine({ name, repository, projects }: OrderedProject["elsewhere"][number]): string {
  const [have, those] = projects.length === 1 ? ["has", "that project"] : ["have", "those projects"]
  const who = projects.map((path) => visible(path)).join(", ")
  return `  ! ${visible(name)} is there all the same: ${who} ${have} ${visible(repository)}, and fewer people may see ${those}`
}

function projectLines(of: OrderedProject, folder: string, { check, quiet }: LinkLinesOptions): string[] {
  const { project, made, replaced, taken_away, taken, elsewhere, unnamed, failed } = of
  return [
    `${visible(project)}/${visible(folder)}: ${summary(of, check)}`,
    ...made.map(({ name, clone }) => `  + ${visible(name)} -> ${visible(clone)}`),
    ...replaced.map(
      ({ name, clone, led_to }) => `  ~ ${visible(name)} -> ${visible(clone)}, led to ${visible(led_to)}`,
    ),
    ...taken_away.map(({ name, led_to }) => `  - ${visible(name)}, led to ${visible(led_to)}`),
    ...taken.map((row) => `  ! ${visible(row.name)} stays: ${holder(row)} has the name for ${visible(row.repository)}`),
    ...(quiet ? [] : elsewhere).map(elsewhereLine),
    ...(quiet ? [] : unnamed).map(
      (repository) => `  ! ${visible(repository)} gets no link: its address gives no name that is plain and its own`,
    ),
    ...failed.map(({ name, why }) => `  ! ${name === undefined ? "the folder" : visible(name)}: ${visible(why)}`),
  ]
}

/** What a run did, or would do, as it is written for a person or for the log of a timer. */
export function linkLines(order: LinksOrder, options: LinkLinesOptions): string[] {
  const { folder, projects, in_order, in_order_projects } = order
  const { quiet } = options
  const hasRemarks = ({ taken, elsewhere, unnamed }: OrderedProject) =>
    taken.length + elsewhere.length + unnamed.length > 0
  const told = projects.filter((of) => hasChanges(of) || (!quiet && hasRemarks(of)))
  const lines = told.flatMap((of) => projectLines(of, folder, options))
  if (quiet) return lines
  const are = in_order === 1 ? "is" : "are"
  return [
    ...lines,
    `${counted(in_order, "link")} in ${counted(in_order_projects, "project")} ${are} in order.`,
    ...closedLines(order.left_out ?? [], "looked at"),
    ...listed("Above the clearance of this command, so their links are left alone:", order.above_clearance ?? []),
    ...listed("Cannot be listed:", order.unread ?? []),
    ...listed(
      "No folder, so nothing is done there:",
      projects.filter(({ no_folder }) => no_folder).map(({ project }) => `${project}/${folder}`),
    ),
    ...listed(
      "Folders for clones that are not there, cannot be listed or lead to the desk:",
      order.clones_unread ?? [],
    ),
    ...(order.clones_incomplete ? ["The search for clones stopped at its limit, so links can be missing."] : []),
    ...listed("Broken records, whose projects are left alone:", order.unread_records ?? []),
  ]
}
