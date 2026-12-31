import { isRecord } from "../describe"
import { changeLines, valueLine, withKey, type Json } from "../records/changes"
import { editedNames } from "../records/name-changes"
import { CLEARABLE_FIELDS, type EditArgs, type GivenLink } from "./edit-checks"
import { writtenText } from "./record"
import { editedRepositories } from "./repository-changes"

/** The fields that a call may change, in the order of the format's page. */
export const EDIT_FIELDS = ["names", "summary", "status", "organization", "links", "repositories"] as const

export type EditField = (typeof EDIT_FIELDS)[number]

const PAGE_ORDER = ["$schema", "version", ...EDIT_FIELDS]

const LINK_ORDER = ["url", "title"]

/** A link that is taken out and added again keeps its place and what else it says, under its new title. */
function editedLinks(held: readonly Json[], { add_links = [], remove_links = [] }: EditArgs): Json[] {
  const added = new Map<unknown, GivenLink>(add_links.map((link) => [link.url, link]))
  const removed = new Set<unknown>(remove_links)
  const kept = held.flatMap((link) => {
    if (!removed.has(link.url)) return [link]
    const again = added.get(link.url)
    if (again === undefined) return []
    added.delete(link.url)
    return [withKey(link, "title", again.title, LINK_ORDER)]
  })
  return [...kept, ...[...added.values()].map(({ url, title }) => ({ url, ...(title !== undefined && { title }) }))]
}

/** The value of each field that a call may change, `undefined` for one that it leaves alone. */
function editedValues(record: Json, args: EditArgs): Partial<Record<EditField, { value: unknown }>> {
  const names = (record.names ?? []) as string[]
  const links = (record.links ?? []) as Json[]
  const repositories = (record.repositories ?? []) as string[]
  const newNames = editedNames(names, args)
  const newLinks = editedLinks(links, args)
  const { status } = args
  const unlessSame = (before: unknown[], after: unknown[]) =>
    JSON.stringify(before) === JSON.stringify(after) ? undefined : { value: after.length > 0 ? after : undefined }
  const texts = CLEARABLE_FIELDS.map((field) => {
    if (args.clear?.includes(field)) return [field, { value: undefined }]
    return [field, args[field] === undefined ? undefined : { value: args[field] }]
  })
  return {
    ...Object.fromEntries(texts),
    names: unlessSame(names, newNames),
    // A record that gives no status is that of a project which is going on.
    status: status === undefined || status === (record.status ?? "active") ? undefined : { value: status },
    links: unlessSame(links, newLinks),
    repositories: unlessSame(repositories, editedRepositories(repositories, args)),
  }
}

/** A record as a call changes it; every key that the call does not name stays as it is. */
export function editedRecord(record: unknown, args: EditArgs): Json {
  let edited = record as Json
  const values = editedValues(edited, args)
  for (const field of EDIT_FIELDS) {
    const change = values[field]
    if (change !== undefined) edited = withKey(edited, field, change.value, PAGE_ORDER)
  }
  return edited
}

/**
 * What goes and what comes in each field that changes, one line each, a value as
 * `write` gives it. Of the links and the repositories only those that go and
 * those that come, a repository as `writtenEntry` gives it.
 */
export function projectLines(
  before: unknown,
  after: Json,
  fields: readonly EditField[],
  write: (value: unknown) => string,
): string {
  const line = (value: unknown) => valueLine(value, write)
  return changeLines(before, after, fields, (field, value) => {
    if (field === "repositories") return (value as string[]).map((text) => line(writtenText(text)))
    return field === "links" && Array.isArray(value) && value.every(isRecord) ? value.map(line) : [line(value)]
  })
}
