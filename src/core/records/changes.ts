import { invalid } from "./refusals"

/** A record, or an entry of one, as the JSON that it is. */
export type Json = Record<string, unknown>

/** The indent of a record's file as it is written. */
export const RECORD_INDENT = 2

/** Whether two lists hold the same values, without regard to their order or to what is given twice. */
export function sameSet(given: readonly string[], held: readonly string[]): boolean {
  const [one, other] = [new Set(given), new Set(held)]
  return one.size === other.size && [...one].every((value) => other.has(value))
}

/** What a call that changes a record says of the fields that it may empty. */
type Clearing<F extends string> = { clear?: readonly F[] } & Partial<Record<F | `old_${F}`, unknown>>

/** Refuses a call that gives a field and clears it, or names what goes of a field which it leaves. */
export function requireClearSense<F extends string>(args: Clearing<F>, fields: readonly F[]): void {
  const clears = (field: F) => args.clear?.includes(field) === true
  for (const field of fields) {
    if (args[field] !== undefined && clears(field)) {
      throw invalid(`The call gives ${field} and clears it too. Do one of the two.`)
    }
  }
  for (const field of fields) {
    if (args[`old_${field}`] !== undefined && args[field] === undefined && !clears(field)) {
      throw invalid(`old_${field} says what goes, and the call neither gives ${field} nor clears it.`)
    }
  }
}

/**
 * An object with a key set to a value, or taken out for `undefined`. A key that
 * it has stays in its place; a new one stands behind the last of its keys that
 * come before it in `order`.
 */
export function withKey(object: Json, key: string, value: unknown, order: readonly string[]): Json {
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

/** The fields that a record holds otherwise afterwards, in the order of `fields`. */
export function changedFields<F extends string>(before: unknown, after: Json, fields: readonly F[]): F[] {
  const held = before as Json
  return fields.filter((field) => JSON.stringify(held[field]) !== JSON.stringify(after[field]))
}

/** A value as a line shows it, as `write` gives it: a list with its entries between brackets. */
export function valueLine(value: unknown, write: (value: unknown) => string): string {
  return Array.isArray(value) ? `[${value.map((entry) => write(entry)).join(", ")}]` : write(value)
}

/**
 * What goes and what comes in each field that changes, one line each, with what
 * a field holds as `linesOf` tells it.
 */
export function changeLines<F extends string>(
  before: unknown,
  after: Json,
  fields: readonly F[],
  linesOf: (field: F, value: unknown) => string[],
): string {
  const lines = fields.flatMap((field) => {
    const [held, now] = [before as Json, after].map((record) => {
      const value = record[field]
      return value === undefined ? [] : linesOf(field, value)
    }) as [string[], string[]]
    return [
      field,
      ...held.filter((entry) => !now.includes(entry)).map((entry) => `- ${entry}`),
      ...now.filter((entry) => !held.includes(entry)).map((entry) => `+ ${entry}`),
    ]
  })
  return lines.join("\n")
}
