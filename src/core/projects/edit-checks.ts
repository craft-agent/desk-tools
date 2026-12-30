import { ToolError } from "../errors"
import { spokenKey } from "../records/names"
import type { ProjectRecord, ProjectStatus } from "./record"
import { invalid } from "./refusals"

/** The fields that a call may empty, each a text that it has to name to replace. */
export const CLEARABLE_FIELDS = ["summary", "organization"] as const

type ClearableField = (typeof CLEARABLE_FIELDS)[number]

export type GivenLink = ProjectRecord["links"][number]

export type EditArgs = {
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

/** The names that a call brings, the one to use in a text first. */
export function addedNames({ main_name, add_names = [] }: EditArgs): string[] {
  return [...(main_name === undefined ? [] : [main_name]), ...add_names]
}

/** The names of a record that a name takes out: the ones spelled so, else all that it means. */
function meantNames(held: readonly string[], given: string): readonly string[] {
  if (held.includes(given)) return [given]
  const key = spokenKey(given)
  return held.filter((name) => spokenKey(name) === key)
}

/** The names of a record that a call does not take out. */
export function keptNames(held: readonly string[], { remove_names = [] }: EditArgs): string[] {
  const taken = new Set(remove_names.flatMap((given) => meantNames(held, given)))
  return held.filter((name) => !taken.has(name))
}

function requireOnce(given: readonly string[], keyOf: (value: string) => string, how: "added" | "taken out"): void {
  const met = new Set<string>()
  for (const value of given) {
    if (met.has(keyOf(value))) throw invalid(`"${value}" is ${how} twice.`)
    met.add(keyOf(value))
  }
}

function requireEachOnce(args: EditArgs): void {
  const asGiven = (value: string) => value
  const { remove_names = [], add_links = [], remove_links = [] } = args
  const added = addedNames(args)
  requireOnce(added, spokenKey, "added")
  requireOnce(remove_names, asGiven, "taken out")
  const both = added.find((name) => remove_names.includes(name))
  if (both !== undefined) throw invalid(`"${both}" is both added and taken out. Leave it out of one of the two.`)
  // An address can stand in both lists, which is how a link gets another title.
  requireOnce(
    add_links.map(({ url }) => url),
    asGiven,
    "added",
  )
  requireOnce(remove_links, asGiven, "taken out")
}

/** Refuses a call that does not make sense by itself. */
export function requireSense(args: EditArgs): void {
  const clears = (field: ClearableField) => args.clear?.includes(field) === true
  for (const field of CLEARABLE_FIELDS) {
    if (args[field] !== undefined && clears(field)) {
      throw invalid(`The call gives ${field} and clears it too. Do one of the two.`)
    }
  }
  for (const field of CLEARABLE_FIELDS) {
    if (args[`old_${field}`] !== undefined && args[field] === undefined && !clears(field)) {
      throw invalid(`old_${field} says what goes, and the call neither gives ${field} nor clears it.`)
    }
  }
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
    throw new ToolError("invalid_argument", message, { details: { reason: "old_value", field, old: held ?? null } })
  }
}

/** Refuses a call that takes out a name or a link which the record does not have. */
export function requireTakenOut({ remove_names = [], remove_links = [] }: EditArgs, record: ProjectRecord): void {
  const name = remove_names.find((given) => meantNames(record.names, given).length === 0)
  if (name !== undefined) {
    throw invalid(`The record has no name "${name}" to take out. Give one in remove_names as the record has it.`)
  }
  const url = remove_links.find((given) => !record.links.some((link) => link.url === given))
  if (url !== undefined) {
    throw invalid(`The record has no link to "${url}" to take out. Give one in remove_links as the record has it.`)
  }
}

function requireNewNames(args: EditArgs, held: readonly string[]): void {
  const kept = keptNames(held, args)
  for (const given of addedNames(args)) {
    // The name to use in a text moves to the front in the spelling that it has.
    if (given === args.main_name && kept.includes(given)) continue
    const there = kept.find((name) => spokenKey(name) === spokenKey(given))
    if (there === undefined) continue
    throw invalid(
      `"${given}" is there already, as "${there}". Take that one out in the same call to spell it another way.`,
    )
  }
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
}
