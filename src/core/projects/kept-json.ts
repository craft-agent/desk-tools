import { randomBytes } from "node:crypto"

const MARK_RANDOM_BYTES = 8

/** A string, with the colon behind it where it is a key, or else a number. */
const STRING_OR_NUMBER = /"[^"\\]*(?:\\.[^"\\]*)*"(?=(\s*:)?)|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g

/** A key that an object of JavaScript would move in front of the others. */
const WHOLE_NUMBER_KEY = /^"(?:0|[1-9]\d*)"$/

/**
 * A JSON text as a value that can be changed and written again with nothing
 * lost: a number stays as it is spelled, and a key stays in its place, also one
 * that is a whole number. `write` gives such a value, or a part of it, as text
 * again; the value holds its numbers as strings.
 */
export function keptJson(text: string): { value: unknown; write: (value: unknown, indent?: number) => string } {
  const mark = `~${randomBytes(MARK_RANDOM_BYTES).toString("hex")}`
  const [numberMark, keyMark] = [`${mark}#`, `${mark}@`]
  const marked = text.replace(STRING_OR_NUMBER, (token: string, colon: string | undefined) => {
    if (!token.startsWith('"')) return `"${numberMark}${token}"`
    return colon !== undefined && WHOLE_NUMBER_KEY.test(token) ? `"${keyMark}${token.slice(1)}` : token
  })
  const marks = new RegExp(`"${numberMark}([^"]*)"|${keyMark}`, "g")
  return {
    value: JSON.parse(marked),
    write: (value, indent) =>
      JSON.stringify(value, null, indent).replace(marks, (_, number: string | undefined) => number ?? ""),
  }
}
