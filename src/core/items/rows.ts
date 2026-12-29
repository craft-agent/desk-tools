import { compareNames } from "../layout/names"
import type { Order, Place } from "../page"

type Value = Place["value"]

type Compare = (a: Value, b: Value) => number

export const ascending: Compare = (a, b) => Number(a) - Number(b)

export const descending: Compare = (a, b) => ascending(b, a)

export const byName: Compare = (a, b) => compareNames(String(a), String(b))

/** An order in which the rows without a value, given as the empty text, come last. */
export function emptyLast(compare: Compare): Compare {
  return (a, b) => (a === "" || b === "" ? Number(a === "") - Number(b === "") : compare(a, b))
}

/** An order of rows by a value, rows of one value by `tie` of their paths. */
export function orderBy<T extends { path: string }>(
  valueOf: (row: T) => Value,
  compare: Compare,
  tie: (a: string, b: string) => number = compareNames,
): Order<T> {
  return {
    placeOf: (row) => ({ value: valueOf(row), path: row.path }),
    compare: (a, b) => compare(a.value, b.value) || tie(a.path, b.path),
  }
}

export function sumOf<K extends string>(rows: readonly Record<K, number>[], key: K): number {
  return rows.reduce((total, row) => total + row[key], 0)
}

/** How many rows have a mark. */
export function countOf<K extends string>(rows: readonly Partial<Record<K, unknown>>[], mark: K): number {
  return rows.filter((row) => row[mark]).length
}
