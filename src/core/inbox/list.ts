import { posix } from "node:path"
import { z } from "zod"
import { ToolError } from "../errors"
import { countSchema, daysThatApply, nextCursorField, totalFields } from "../items/fields"
import { ascending, byName, countOf, descending, emptyLast, orderBy, sumOf } from "../items/rows"
import { scanItems, unreadOf, type ItemFolder } from "../items/scan"
import { MAX_NAMED } from "../items/walk"
import { leftOut, openDesk, type Desk } from "../layout/desk"
import { compareNames, nameKey } from "../layout/names"
import { pageRequest, type Order } from "../page"
import type { ToolContext } from "../tool"
import { describeItem, itemSchema, type Item } from "./item"
import { readInbox, sourceItems, type InboxItem } from "./places"

export const SORTS = ["oldest", "recent", "size", "name", "source"] as const

type Sort = (typeof SORTS)[number]

type ListArgs = {
  source?: string
  no_source?: boolean
  min_wait_days?: number
  sort?: Sort
  limit?: number
  cursor?: string
}

const sourceSchema = z.object({
  source: z.string().nullable().describe("The name of the source's folder, or null for the items that lie loose."),
  items: countSchema.describe("How many of its items matched."),
  files: countSchema.describe("The number of everything in them that is no folder."),
  bytes: countSchema.describe("The size of everything in them."),
  wait_days: countSchema.describe("The days that the one of them that has waited longest has waited."),
})

type Source = z.infer<typeof sourceSchema>

/** What `list` gives beside what both methods do. */
export const listShape = {
  items: z.array(itemSchema).optional().describe("list: the items of this page."),
  totals: z
    .object({
      items: countSchema.describe("How many items matched."),
      files: totalFields.files,
      bytes: totalFields.bytes,
      holds_instructions: totalFields.holds_instructions,
      incomplete: totalFields.incomplete,
      overdue: countSchema
        .optional()
        .describe("How many of them are marked overdue, there only when a number of days applies."),
    })
    .optional()
    .describe("list: the sums over every item that matched, not only those of this page."),
  sources: z
    .array(sourceSchema)
    .optional()
    .describe(
      "list: the sources with an item that matched, the one that has waited longest first; without source, no_source and min_wait_days also those that have no item, after the others by name.",
    ),
  sources_total: countSchema
    .optional()
    .describe(
      "list: how many there are to name in sources, also past what it holds; the loose items count as one where there are some.",
    ),
  cursor: nextCursorField,
  left_out: z
    .array(z.string())
    .optional()
    .describe("list: the inbox where it is closed to this harness, else nothing."),
}

type Row = { path: string; item: Item; name: string; oldest: number }

const bySource = emptyLast(byName)

/** Rows of one source by the names of their items. */
function byItemName(a: string, b: string): number {
  return compareNames(posix.basename(a), posix.basename(b)) || compareNames(a, b)
}

const ORDERS: Readonly<Record<Sort, Order<Row>>> = {
  oldest: orderBy((row) => row.oldest, ascending),
  recent: orderBy((row) => row.oldest, descending),
  size: orderBy((row) => row.item.bytes, descending),
  name: orderBy((row) => row.name, byName),
  source: orderBy((row) => row.item.source ?? "", bySource, byItemName),
}

/** The folders of the sources that a name means; the refusal of one that is not there says which are. */
function sourcesNamed(sources: readonly string[], given: string): string[] {
  const named = sources.filter((name) => nameKey(name) === nameKey(given))
  if (named.length > 0) return named
  throw new ToolError("not_found", `There is no source "${given}" in the inbox.`, {
    details: { reason: "unknown_source", sources: sources.slice(0, MAX_NAMED), sources_total: sources.length },
  })
}

/** The folders whose entries a list is about. A closed inbox has none, since it is looked at in no way. */
async function inboxFolders(
  desk: Desk,
  { source, looseOnly }: { source: string | undefined; looseOnly: boolean },
  signal: AbortSignal | undefined,
): Promise<ItemFolder<InboxItem>[]> {
  if (!desk.sight.inbox) return []
  const path = desk.layout.folders.inbox
  const inbox = await readInbox(desk, signal)
  if (inbox === "unread") return [{ path, entries: async () => inbox }]
  const loose = { path, entries: async () => inbox.loose }
  if (looseOnly) return [loose]
  const sources = source === undefined ? inbox.sources : sourcesNamed(inbox.sources, source)
  const folders = sources.map((name) => ({ path: `${path}/${name}`, entries: () => sourceItems(desk, name, signal) }))
  return source === undefined ? [loose, ...folders] : folders
}

function totalsOf(items: readonly Item[], withOverdue: boolean) {
  return {
    items: items.length,
    files: sumOf(items, "files"),
    bytes: sumOf(items, "bytes"),
    holds_instructions: countOf(items, "holds_instructions"),
    incomplete: countOf(items, "incomplete"),
    ...(withOverdue && { overdue: countOf(items, "overdue") }),
  }
}

function noItemsOf(source: string | null): Source {
  return { source, items: 0, files: 0, bytes: 0, wait_days: 0 }
}

/**
 * The sums of each source's items, the source that has waited longest first,
 * then the `emptySources`, as they are given.
 */
function sourcesOf(items: readonly Item[], emptySources: readonly string[]) {
  const sums = new Map<string | null, Source>()
  for (const { source, files, bytes, wait_days } of items) {
    const sum = sums.get(source) ?? noItemsOf(source)
    sums.set(source, {
      source,
      items: sum.items + 1,
      files: sum.files + files,
      bytes: sum.bytes + bytes,
      wait_days: Math.max(sum.wait_days, wait_days),
    })
  }
  const sources = [
    ...[...sums.values()].sort((a, b) => b.wait_days - a.wait_days || bySource(a.source ?? "", b.source ?? "")),
    ...emptySources.map(noItemsOf),
  ]
  return { sources: sources.slice(0, MAX_NAMED), sources_total: sources.length }
}

export async function listInbox(args: ListArgs, ctx: ToolContext, initCommand: string) {
  const { source, min_wait_days, sort = "oldest", limit, cursor } = args
  const looseOnly = args.no_source === true
  if (source !== undefined && looseOnly) {
    throw new ToolError("invalid_argument", "Give source or no_source, not both.")
  }
  const query = { read: "inbox", method: "list", source, no_source: looseOnly, min_wait_days, sort }
  const pageOf = pageRequest(query, { limit, cursor })
  const desk = await openDesk(ctx, initCommand)
  const now = Date.now()
  const folders = await inboxFolders(desk, { source, looseOnly }, ctx.signal)
  const scan = await scanItems(desk.layout, folders, ctx.signal)
  const overdueAfter = daysThatApply(min_wait_days, ctx.options, "inbox_wait_days")
  const rows: Row[] = scan.found.map(({ entry, measured }) => ({
    path: entry.path,
    item: describeItem(entry, measured, now, overdueAfter),
    name: entry.name,
    oldest: measured.oldest,
  }))
  const matched = rows.filter(
    ({ item }) => min_wait_days === undefined || item.wait_days >= min_wait_days || item.incomplete,
  )
  const items = matched.map(({ item }) => item)
  const page = pageOf(matched, ORDERS[sort])
  const unfiltered = source === undefined && !looseOnly && min_wait_days === undefined
  // The folder of the loose items is the inbox itself; every other one is a source's.
  const emptySources = scan.empty
    .filter((path) => path !== desk.layout.folders.inbox)
    .map((path) => posix.basename(path))
  return {
    root: desk.layout.root,
    overdue_after_days: overdueAfter,
    items: page.rows.map(({ item }) => item),
    totals: totalsOf(items, overdueAfter !== null),
    ...sourcesOf(items, unfiltered ? emptySources : []),
    ...(page.cursor !== undefined && { cursor: page.cursor }),
    ...unreadOf(scan),
    left_out: leftOut(desk, [], ["inbox"]),
  }
}
