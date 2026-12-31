import { z } from "zod"
import { countSchema } from "../items/fields"
import { ITEM_KINDS } from "../items/kind"
import type { LinksOrder } from "./order"

/** The most rows of one list that a result gives. */
export const MAX_SHOWN_LINKS = 200

const linkField = z.string().describe("The link, by its path from the desk's root.")
const repositoryField = z.string().describe("The repository, by its address.")
const cloneField = z.string().describe("The clone that the link leads to, by its absolute path.")
const ledToField = z.string().describe("What the link said before.")

const listOf = <S extends z.ZodRawShape>(shape: S, said: string) => z.array(z.object(shape)).optional().describe(said)

const totalOf = (list: string) => countSchema.optional().describe(`How many rows ${list} has in all.`)

export const inOrderSchema = countSchema.describe(
  "How many of the wanted links are right, those that were just made among them.",
)

/** What a result says of the links, by link. What has nothing to say is left out. */
export const linksShape = {
  made: listOf({ link: linkField, repository: repositoryField, clone: cloneField }, "The links that were made."),
  made_total: totalOf("made"),
  replaced: listOf(
    { link: linkField, repository: repositoryField, clone: cloneField, led_to: ledToField },
    "The links to another clone, or to none any more, in whose place another one was made.",
  ),
  replaced_total: totalOf("replaced"),
  removed: listOf({ link: linkField, led_to: ledToField }, "The links that were taken away."),
  removed_total: totalOf("removed"),
  taken: listOf(
    {
      link: linkField,
      repository: repositoryField,
      by: z
        .enum(ITEM_KINDS)
        .optional()
        .describe("What has the name: a file, a folder, a link to where no clone was found, or something else."),
      leads_to: z.string().optional().describe("Where the link that has the name leads, as it says."),
    },
    "The links that cannot be made, since something of the person's has the name.",
  ),
  taken_total: totalOf("taken"),
  elsewhere: listOf(
    {
      link: linkField,
      repository: repositoryField,
      projects: z.array(z.string()).describe("The projects that have it, by their paths from the desk's root."),
    },
    "The links that are there although other projects have the repository, since fewer people may see those: that the link is not there would tell of them.",
  ),
  elsewhere_total: totalOf("elsewhere"),
  unnamed: listOf(
    {
      link: z.string().describe("The folder that holds no link for it, by its path from the desk's root."),
      repository: repositoryField,
    },
    "The repositories that get no link, since their addresses give no name for one.",
  ),
  unnamed_total: totalOf("unnamed"),
  no_folder: z
    .array(z.string())
    .optional()
    .describe("Where something that is no folder has the name of the folder of the links, so nothing is done there."),
  errors: z
    .record(z.string(), z.string())
    .optional()
    .describe("What failed, by link; under * where putting the links in order failed as a whole."),
  in_order: inOrderSchema.optional(),
  above_clearance: z
    .array(z.string())
    .optional()
    .describe("Projects whose links are left alone, since their audience is above this harness's clearance."),
  unread: z
    .array(z.string())
    .optional()
    .describe("Areas that cannot be listed, and folders of records that cannot be read."),
  clones_unread: z
    .array(z.string())
    .optional()
    .describe("Folders for clones that are not there, cannot be listed or lead to the desk: no link into them goes."),
  clones_incomplete: z
    .literal(true)
    .optional()
    .describe("The search for clones stopped at its limit, so that a link can be missing."),
}

export const linksSchema = z.object(linksShape)

export type LinksAnswer = z.input<typeof linksSchema>

/** A list with its total as a result gives them, cut to what it shows; nothing where it is empty. */
function capped<K extends "made" | "replaced" | "removed" | "taken" | "elsewhere" | "unnamed", R>(
  key: K,
  rows: readonly R[],
) {
  if (rows.length === 0) return {}
  const listed = { [key]: rows.slice(0, MAX_SHOWN_LINKS), [`${key}_total`]: rows.length }
  return listed as Record<K, R[]> & Record<`${K}_total`, number>
}

/** What a run tells of each project's links, by their paths from the desk's root. */
export function linksAnswer(order: LinksOrder): LinksAnswer {
  const { folder, projects, in_order, above_clearance, unread, clones_unread, clones_incomplete } = order
  const folderOf = (project: string) => `${project}/${folder}`
  const at = (project: string, name: string) => `${folderOf(project)}/${name}`
  const made = projects.flatMap(({ project, made }) =>
    made.map(({ name, ...rest }) => ({ link: at(project, name), ...rest })),
  )
  const replaced = projects.flatMap(({ project, replaced }) =>
    replaced.map(({ name, ...rest }) => ({ link: at(project, name), ...rest })),
  )
  const removed = projects.flatMap(({ project, taken_away }) =>
    taken_away.map(({ name, led_to }) => ({ link: at(project, name), led_to })),
  )
  const taken = projects.flatMap(({ project, taken }) =>
    taken.map(({ name, ...rest }) => ({ link: at(project, name), ...rest })),
  )
  const elsewhere = projects.flatMap(({ project, elsewhere }) =>
    elsewhere.map(({ name, ...rest }) => ({ link: at(project, name), ...rest })),
  )
  const unnamed = projects.flatMap(({ project, unnamed }) =>
    unnamed.map((repository) => ({ link: folderOf(project), repository })),
  )
  const noFolder = projects.filter(({ no_folder }) => no_folder).map(({ project }) => folderOf(project))
  const errors = projects.flatMap(({ project, failed }) =>
    failed.map(({ name, why }) => [name === undefined ? folderOf(project) : at(project, name), why] as const),
  )
  return {
    ...capped("made", made),
    ...capped("replaced", replaced),
    ...capped("removed", removed),
    ...capped("taken", taken),
    ...capped("elsewhere", elsewhere),
    ...capped("unnamed", unnamed),
    ...(noFolder.length > 0 && { no_folder: noFolder }),
    ...(errors.length > 0 && { errors: Object.fromEntries(errors) }),
    in_order,
    ...(above_clearance && { above_clearance }),
    ...(unread && { unread }),
    ...(clones_unread && { clones_unread }),
    ...(clones_incomplete && { clones_incomplete }),
  }
}
