import { createHash } from "node:crypto"
import { z } from "zod"
import { ToolError } from "./errors"
import { canonicalJson } from "./pin"

/** The rows of a page, and the most when asked for, as docs/conventions.md gives them. */
export const DEFAULT_PAGE_ROWS = 50
export const MAX_PAGE_ROWS = 200

/** Where a row stands in an order: what it is ordered by, and the path that tells it from every other. */
export type Place = { value: number | string; path: string }

export type Order<T> = {
  compare: (a: Place, b: Place) => number
  placeOf: (row: T) => Place
}

export type Page<T> = { rows: T[]; cursor?: string }

const cursorSchema = z.strictObject({
  query: z.string(),
  after: z.strictObject({ value: z.union([z.number(), z.string()]), path: z.string() }),
})

type Cursor = z.infer<typeof cursorSchema>

function digestOf(query: Record<string, unknown>): string {
  return createHash("sha256").update(canonicalJson(query)).digest("hex")
}

function writeCursor(cursor: Cursor): string {
  return Buffer.from(JSON.stringify(cursor)).toString("base64url")
}

/** The place a cursor stopped at, or a refusal where it is none or one of another query. */
function readCursor(text: string, query: string): Place {
  let value: unknown
  try {
    value = JSON.parse(Buffer.from(text, "base64url").toString("utf8"))
  } catch {
    value = undefined
  }
  const cursor = cursorSchema.safeParse(value)
  if (!cursor.success || cursor.data.query !== query) {
    throw new ToolError("invalid_argument", "This cursor does not continue this read. Start again without it.")
  }
  return cursor.data.after
}

/**
 * The page a call asks for. `query` is all that decides which rows there are
 * and in what order, so never the limit. The cursor is read at once, so that a
 * wrong one is refused before the rows are made. A page starts after the place
 * of the last row returned, so that rows which came or went do not shift it.
 */
export function pageRequest(
  query: Record<string, unknown>,
  { limit = DEFAULT_PAGE_ROWS, cursor }: { limit?: number; cursor?: string },
): <T>(rows: readonly T[], order: Order<T>) => Page<T> {
  const digest = digestOf(query)
  const after = cursor === undefined ? undefined : readCursor(cursor, digest)
  return <T>(rows: readonly T[], { compare, placeOf }: Order<T>): Page<T> => {
    const sorted = [...rows].sort((a, b) => compare(placeOf(a), placeOf(b)))
    const first = after === undefined ? 0 : sorted.findIndex((row) => compare(placeOf(row), after) > 0)
    const rest = first < 0 ? [] : sorted.slice(first)
    const page = rest.slice(0, limit)
    if (rest.length <= limit) return { rows: page }
    return { rows: page, cursor: writeCursor({ query: digest, after: placeOf(page.at(-1)!) }) }
  }
}
