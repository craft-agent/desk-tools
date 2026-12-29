import { z } from "zod"
import { ToolError } from "../errors"
import { countSchema, daysThatApply, nextCursorField, totalFields } from "../items/fields"
import { ascending, byName, countOf, descending, emptyLast, orderBy, sumOf } from "../items/rows"
import { scanItems, unreadOf } from "../items/scan"
import { leftOut, openDesk } from "../layout/desk"
import { pageRequest, type Order } from "../page"
import type { ToolContext } from "../tool"
import { describeDraft, draftSchema, type Draft } from "./draft"
import { draftEntries, draftsFolders } from "./places"

export const SORTS = ["recent", "idle", "size", "name", "started"] as const

type Sort = (typeof SORTS)[number]

type ListArgs = {
  project?: string
  no_project?: boolean
  min_idle_days?: number
  sort?: Sort
  limit?: number
  cursor?: string
}

/** What `list` gives beside what both methods do. */
export const listShape = {
  drafts: z.array(draftSchema).optional().describe("list: the drafts of this page."),
  totals: z
    .object({
      drafts: countSchema.describe("How many drafts matched, those marked misnamed among them."),
      files: totalFields.files,
      bytes: totalFields.bytes,
      misnamed: countSchema.describe("How many of them are marked misnamed."),
      holds_instructions: totalFields.holds_instructions,
      incomplete: totalFields.incomplete,
      idle: countSchema
        .optional()
        .describe("How many of them are marked idle, there only when a number of days applies."),
    })
    .optional()
    .describe("list: the sums over every draft that matched, not only those of this page."),
  cursor: nextCursorField,
  left_out: z
    .array(z.string())
    .optional()
    .describe("list: the areas and the drafts folder with something closed to this harness."),
}

type Row = { path: string; draft: Draft; name: string; newest: number }

const ORDERS: Readonly<Record<Sort, Order<Row>>> = {
  recent: orderBy((row) => row.newest, descending),
  idle: orderBy((row) => row.newest, ascending),
  size: orderBy((row) => row.draft.bytes, descending),
  name: orderBy((row) => row.name, byName),
  // Days as `YYYY-MM-DD` sort as text.
  started: orderBy((row) => row.draft.started ?? "", emptyLast(byName)),
}

function totalsOf(drafts: readonly Draft[], withIdle: boolean) {
  return {
    drafts: drafts.length,
    files: sumOf(drafts, "files"),
    bytes: sumOf(drafts, "bytes"),
    misnamed: countOf(drafts, "misnamed"),
    holds_instructions: countOf(drafts, "holds_instructions"),
    incomplete: countOf(drafts, "incomplete"),
    ...(withIdle && { idle: countOf(drafts, "idle") }),
  }
}

export async function listDrafts(args: ListArgs, ctx: ToolContext, initCommand: string) {
  const { project, min_idle_days, sort = "recent", limit, cursor } = args
  const rootOnly = args.no_project === true
  if (project !== undefined && rootOnly) {
    throw new ToolError("invalid_argument", "Give project or no_project, not both.")
  }
  const query = { read: "drafts", method: "list", project, no_project: rootOnly, min_idle_days, sort }
  const pageOf = pageRequest(query, { limit, cursor })
  const desk = await openDesk(ctx, initCommand)
  const now = Date.now()
  const { folders, areas } = await draftsFolders(desk, { project, rootOnly }, ctx.signal)
  const listed = folders.map((folder) => ({ path: folder.path, entries: () => draftEntries(folder, ctx.signal) }))
  const scan = await scanItems(desk.layout, listed, ctx.signal)
  const idleAfter = daysThatApply(min_idle_days, ctx.options, "draft_idle_days")
  const rows: Row[] = scan.found.map(({ entry, measured }) => ({
    path: entry.path,
    draft: describeDraft(entry, measured, now, idleAfter),
    name: entry.name,
    newest: measured.newest,
  }))
  const matched = rows.filter(({ draft }) => min_idle_days === undefined || draft.idle_days >= min_idle_days)
  const page = pageOf(matched, ORDERS[sort])
  const unlisted = areas.filter(({ unreadable }) => unreadable).map(({ area }) => area.name)
  return {
    root: desk.layout.root,
    idle_after_days: idleAfter,
    drafts: page.rows.map(({ draft }) => draft),
    totals: totalsOf(
      matched.map(({ draft }) => draft),
      idleAfter !== null,
    ),
    ...(page.cursor !== undefined && { cursor: page.cursor }),
    ...unreadOf(scan, unlisted),
    ...(project === undefined && { left_out: leftOut(desk, areas, ["drafts"]) }),
  }
}
