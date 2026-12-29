import { z } from "zod"
import { ToolError } from "../errors"
import { countSchema, daysThatApply, pathIn } from "../items/fields"
import { itemSpellings } from "../items/places"
import { hasReplacedBytes, MAX_NAMED, measure, READ_LIMITS, walkBudget } from "../items/walk"
import type { Measure, WalkBudget } from "../items/walk"
import { leftOut, openDesk, type Desk } from "../layout/desk"
import { compareNames } from "../layout/names"
import { pageRequest, type Order, type Place } from "../page"
import type { ToolContext } from "../tool"
import { describeDraft, draftSchema, type Draft } from "./draft"
import { draftEntries, draftsFolders, type DraftEntry, type DraftsFolder } from "./places"

export const SORTS = ["recent", "idle", "size", "name", "started"] as const

export type Sort = (typeof SORTS)[number]

export type ListArgs = {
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
      files: countSchema.describe("The number of everything in them that is no folder."),
      bytes: countSchema.describe("The size of everything in them."),
      misnamed: countSchema.describe("How many of them are marked misnamed."),
      holds_instructions: countSchema.describe("How many of them are marked holds_instructions."),
      incomplete: countSchema.describe("How many of them are marked incomplete."),
      idle: countSchema
        .optional()
        .describe("How many of them are marked idle, there only when a number of days applies."),
    })
    .optional()
    .describe("list: the sums over every draft that matched, not only those of this page."),
  cursor: z.string().optional().describe("list: gives the next page, there only when there is one."),
  left_out: z
    .array(z.string())
    .optional()
    .describe("list: the areas and the drafts folder with something closed to this harness."),
}

type Row = { draft: Draft; name: string; newest: number }

type Found = {
  drafts: { entry: DraftEntry; measured: Measure }[]
  unread: string[]
  unreadTotal: number
}

type Value = Place["value"]

function orderBy(valueOf: (row: Row) => Value, compare: (a: Value, b: Value) => number): Order<Row> {
  return {
    placeOf: (row) => ({ value: valueOf(row), path: row.draft.path }),
    compare: (a, b) => compare(a.value, b.value) || compareNames(a.path, b.path),
  }
}

const ascending = (a: Value, b: Value) => Number(a) - Number(b)
const descending = (a: Value, b: Value) => ascending(b, a)
const byName = (a: Value, b: Value) => compareNames(String(a), String(b))

/** Days as `YYYY-MM-DD` sort as text; the empty one of a draft without a day comes last. */
const byDay = (a: Value, b: Value) => (a === "" || b === "" ? Number(a === "") - Number(b === "") : byName(a, b))

const ORDERS: Readonly<Record<Sort, Order<Row>>> = {
  recent: orderBy((row) => row.newest, descending),
  idle: orderBy((row) => row.newest, ascending),
  size: orderBy((row) => row.draft.bytes, descending),
  name: orderBy((row) => row.name, byName),
  started: orderBy((row) => row.draft.started ?? "", byDay),
}

/** Whether the system refused a call, as against a bug or a cancellation. */
function isSystemError(error: unknown): boolean {
  return error instanceof Error && "syscall" in error
}

/** A draft measured, `"gone"` since it was listed, or `"unseen"` where the system does not let it be looked at. */
async function measureListed(
  desk: Desk,
  entry: DraftEntry,
  budget: WalkBudget,
  signal: AbortSignal | undefined,
): Promise<Measure | "gone" | "unseen"> {
  try {
    const measured = await measure(entry.at, budget, { signal, spellings: itemSpellings(desk.layout, entry.path) })
    return measured ?? (hasReplacedBytes(entry.name) ? "unseen" : "gone")
  } catch (error) {
    if (!isSystemError(error)) throw error
    return "unseen"
  }
}

/** Measures the drafts of each folder, one after another, so that one budget holds them all. */
async function findDrafts(desk: Desk, folders: DraftsFolder[], signal: AbortSignal | undefined): Promise<Found> {
  const budget = walkBudget(READ_LIMITS)
  const found: Found = { drafts: [], unread: [], unreadTotal: 0 }
  for (const folder of folders) {
    const entries = await draftEntries(folder, signal)
    let unknown = entries === "unread"
    for (const entry of entries === "unread" ? [] : entries) {
      const measured = await measureListed(desk, entry, budget, signal)
      if (measured === "unseen") unknown = true
      if (typeof measured === "string") continue
      found.drafts.push({ entry, measured })
      found.unread.push(...measured.unread.items.map((path) => pathIn(entry.path, path)))
      found.unreadTotal += measured.unread.total
    }
    if (unknown) {
      found.unread.push(folder.path)
      found.unreadTotal += 1
    }
  }
  return found
}

function totalsOf(drafts: readonly Draft[], withIdle: boolean) {
  const sum = (of: "files" | "bytes") => drafts.reduce((total, draft) => total + draft[of], 0)
  const marked = (mark: "idle" | "misnamed" | "holds_instructions" | "incomplete") =>
    drafts.filter((draft) => draft[mark]).length
  return {
    drafts: drafts.length,
    files: sum("files"),
    bytes: sum("bytes"),
    misnamed: marked("misnamed"),
    holds_instructions: marked("holds_instructions"),
    incomplete: marked("incomplete"),
    ...(withIdle && { idle: marked("idle") }),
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
  const found = await findDrafts(desk, folders, ctx.signal)
  const idleAfter = daysThatApply(min_idle_days, ctx.options, "draft_idle_days")
  const rows: Row[] = found.drafts.map(({ entry, measured }) => ({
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
    unread: [...unlisted, ...found.unread].sort(compareNames).slice(0, MAX_NAMED),
    unread_total: unlisted.length + found.unreadTotal,
    ...(found.drafts.some(({ measured }) => measured.ended) && { limit_reached: true as const }),
    ...(project === undefined && { left_out: leftOut(desk, areas, ["drafts"]) }),
  }
}
