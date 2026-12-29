import { describe, expect, test } from "bun:test"
import { DEFAULT_PAGE_ROWS, MAX_PAGE_ROWS, pageRequest, type Order } from "./page"

type Row = { path: string; size: number }

const BY_SIZE: Order<Row> = {
  placeOf: ({ path, size }) => ({ value: size, path }),
  compare: (a, b) => Number(b.value) - Number(a.value) || a.path.localeCompare(b.path),
}

const QUERY = { method: "list", sort: "size", project: undefined }

const row = (path: string, size: number): Row => ({ path, size })
const ROWS = [row("c", 1), row("a", 2), row("e", 3), row("b", 2), row("d", 2)]

const pageOf = (rows: Row[], request: { limit?: number; cursor?: string } = {}, query: object = QUERY) => {
  const page = pageRequest({ ...query }, request)(rows, BY_SIZE)
  return { paths: page.rows.map(({ path }) => path), cursor: page.cursor }
}

const refused = expect.objectContaining({
  code: "invalid_argument",
  message: "This cursor does not continue this read. Start again without it.",
})

describe("pageRequest", () => {
  test("has the rows of the conventions", () => {
    expect([DEFAULT_PAGE_ROWS, MAX_PAGE_ROWS]).toEqual([50, 200])
  })

  test("gives 50 rows unless asked, and a cursor only when something is left", () => {
    const rows = Array.from({ length: 51 }, (_, index) => row(String(index), 0))
    expect(pageOf(rows).paths).toHaveLength(50)
    expect(pageOf(rows).cursor).toBeString()
    expect(pageOf(rows.slice(1)).cursor).toBeUndefined()
    expect(pageOf(rows, { limit: 51 }).cursor).toBeUndefined()
    expect(pageOf([])).toEqual({ paths: [], cursor: undefined })
  })

  test("goes through the order page by page, also with another limit", () => {
    const first = pageOf(ROWS, { limit: 2 })
    expect(first.paths).toEqual(["e", "a"])
    const second = pageOf(ROWS, { limit: 1, cursor: first.cursor })
    expect(second.paths).toEqual(["b"])
    expect(pageOf(ROWS, { limit: 5, cursor: second.cursor })).toEqual({ paths: ["d", "c"], cursor: undefined })
  })

  test("starts after the last row returned, whichever rows came or went", () => {
    const { cursor } = pageOf(ROWS, { limit: 2 })
    const changed = [...ROWS.filter(({ path }) => path !== "a" && path !== "e"), row("new", 9), row("aa", 2)]
    expect(pageOf(changed, { cursor }).paths).toEqual(["aa", "b", "d", "c"])
    expect(pageOf([row("e", 3)], { cursor })).toEqual({ paths: [], cursor: undefined })
  })

  test("continues the same query however its keys are ordered, and no other", () => {
    const { cursor } = pageOf(ROWS, { limit: 2 })
    expect(pageOf(ROWS, { cursor }, { sort: "size", method: "list" }).paths).toEqual(["b", "d", "c"])
    for (const query of [
      { ...QUERY, sort: "name" },
      { ...QUERY, project: "Acme" },
    ]) {
      expect(() => pageOf(ROWS, { cursor }, query)).toThrow(refused)
    }
  })

  test("refuses a cursor that cannot be read, before there are rows", () => {
    const written = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url")
    for (const cursor of ["", "!!", written(null), written({ query: "x" }), written("x".repeat(3))]) {
      expect(() => pageRequest(QUERY, { cursor })).toThrow(refused)
    }
  })
})
