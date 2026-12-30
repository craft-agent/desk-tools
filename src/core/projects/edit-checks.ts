import { requireClearSense } from "../records/changes"
import { asGiven, requireNamesOnce, requireNamesTakenOut, requireNewNames, requireOnce } from "../records/name-changes"
import { invalid, oldValueError } from "../records/refusals"
import type { ProjectRecord, ProjectStatus } from "./record"
import {
  requireNewRepositories,
  requireRepositoriesOnce,
  requireRepositoriesTakenOut,
  type RepositoryChanges,
} from "./repository-changes"

/** The fields that a call may empty, each a text that it has to name to replace. */
export const CLEARABLE_FIELDS = ["summary", "organization"] as const

type ClearableField = (typeof CLEARABLE_FIELDS)[number]

export type GivenLink = ProjectRecord["links"][number]

export type EditArgs = RepositoryChanges & {
  project: string
  main_name?: string
  add_names?: readonly string[]
  remove_names?: readonly string[]
  summary?: string
  old_summary?: string
  organization?: string
  old_organization?: string
  status?: ProjectStatus
  add_links?: readonly GivenLink[]
  remove_links?: readonly string[]
  clear?: readonly ClearableField[]
  shared_name?: boolean
}

function requireEachOnce(args: EditArgs): void {
  const { add_links = [], remove_links = [] } = args
  requireNamesOnce(args)
  // An address can stand in both lists, which is how a link gets another title.
  requireOnce(
    add_links.map(({ url }) => url),
    asGiven,
    "added",
  )
  requireOnce(remove_links, asGiven, "taken out")
  requireRepositoriesOnce(args)
}

/** Refuses a call that does not make sense by itself. */
export function requireSense(args: EditArgs): void {
  requireClearSense(args, CLEARABLE_FIELDS)
  requireEachOnce(args)
}

/**
 * Refuses a call that replaces or clears a text without naming it as it is, and
 * one that names a text which is not there.
 */
export function requireOldValues(args: EditArgs, record: ProjectRecord): void {
  for (const field of CLEARABLE_FIELDS) {
    const held = record[field]
    const given = args[field]
    const named = args[`old_${field}`]
    const replaces =
      held !== undefined && (args.clear?.includes(field) || (given !== undefined && given !== held)) === true
    if (named === undefined ? !replaces : named === held) continue
    const message =
      named === undefined
        ? `The call replaces the ${field}. Name in old_${field} what is there.`
        : `The record has another ${field} than the call says. View the project and name in old_${field} what is there.`
    throw oldValueError(message, field, held ?? null)
  }
}

/** Refuses a call that takes out a name, a link or a repository which the record does not have. */
export function requireTakenOut(args: EditArgs, record: ProjectRecord): void {
  requireNamesTakenOut(args, record.names)
  const url = args.remove_links?.find((given) => !record.links.some((link) => link.url === given))
  if (url !== undefined) {
    throw invalid(`The record has no link to "${url}" to take out. Give one in remove_links as the record has it.`)
  }
  requireRepositoriesTakenOut(args, record.repositories)
}

function requireNewLinks({ add_links = [], remove_links = [] }: EditArgs, record: ProjectRecord): void {
  for (const { url, title } of add_links) {
    const held = record.links.find((link) => link.url === url)
    if (held === undefined) continue
    if (!remove_links.includes(url)) {
      throw invalid(`"${url}" is there already. Take that link out in the same call to give it another title.`)
    }
    if (held.title === title) {
      throw invalid(`"${url}" is both added and taken out with the title that it has. Leave it out of both lists.`)
    }
  }
}

/** Refuses a call that adds what the record has and keeps. */
export function requireNewValues(args: EditArgs, record: ProjectRecord): void {
  requireNewNames(args, record.names)
  requireNewLinks(args, record)
  requireNewRepositories(args, record.repositories)
}
