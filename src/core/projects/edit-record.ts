import { isRecord } from "../describe"
import { addedNames, CLEARABLE_FIELDS, keptNames, type EditArgs, type GivenLink } from "./edit-checks"

/** The fields that a call may change, in the order of the format's page. */
export const EDIT_FIELDS = ["names", "summary", "status", "organization", "links"] as const

export type EditField = (typeof EDIT_FIELDS)[number]

const PAGE_ORDER = ["$schema", "version", ...EDIT_FIELDS]

const LINK_ORDER = ["url", "title"]

/** A record, or a link of one, as the JSON that it is. */
type Json = Record<string, unknown>

/**
 * An object with a key set to a value, or taken out for `undefined`. A key that
 * it has stays in its place; a new one stands behind the last of its keys that
 * come before it in `order`.
 */
function withKey(object: Json, key: string, value: unknown, order: readonly string[]): Json {
  if (value === undefined) {
    const { [key]: _, ...others } = object
    return others
  }
  if (Object.hasOwn(object, key)) return { ...object, [key]: value }
  const entries = Object.entries(object)
  const places = order.slice(0, order.indexOf(key)).map((earlier) => entries.findIndex(([name]) => name === earlier))
  entries.splice(Math.max(-1, ...places) + 1, 0, [key, value])
  return Object.fromEntries(entries)
}

function editedNames(held: readonly string[], args: EditArgs): string[] {
  const { main_name, add_names = [] } = args
  const names = [...keptNames(held, args), ...add_names]
  return main_name === undefined ? names : [main_name, ...names.filter((name) => name !== main_name)]
}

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

export function changedFields(before: unknown, after: Json): EditField[] {
  const held = before as Json
  return EDIT_FIELDS.filter((field) => JSON.stringify(held[field]) !== JSON.stringify(after[field]))
}

/**
 * What goes and what comes in each field that changes, one line each, a value as
 * `write` gives it. Of the links only those that go and those that come.
 */
export function changeLines(
  before: unknown,
  after: Json,
  fields: readonly EditField[],
  write: (value: unknown) => string,
): string {
  const line = (value: unknown) =>
    Array.isArray(value) ? `[${value.map((entry) => write(entry)).join(", ")}]` : write(value)
  const lines = fields.flatMap((field) => {
    const [held, now] = [before as Json, after].map((record) => {
      const value = record[field]
      if (value === undefined) return []
      return field === "links" && Array.isArray(value) && value.every(isRecord) ? value.map(line) : [line(value)]
    }) as [string[], string[]]
    return [
      field,
      ...held.filter((entry) => !now.includes(entry)).map((entry) => `- ${entry}`),
      ...now.filter((entry) => !held.includes(entry)).map((entry) => `+ ${entry}`),
    ]
  })
  return lines.join("\n")
}
