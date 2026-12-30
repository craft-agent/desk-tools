import { sep } from "node:path"

/** The longest name a folder or a file can have on the usual volumes, in bytes of UTF-8. */
export const MAX_NAME_BYTES = 255

/** A control character could forge a line wherever the name is shown. */
const CONTROL_CHARACTER = /\p{Cc}/u

/**
 * The folder harnesses read skills from, so whatever a job holds there would be
 * loaded as one, and the folder git keeps a repository's history in.
 */
const RESERVED_NAMES: ReadonlySet<string> = new Set([".agents", ".git"])

/** What HFS+ passes over where it compares two names: joiners and marks of direction that nobody sees. */
const PASSED_OVER = /[\u200C-\u200F\u202A-\u202E\u206A-\u206F\uFEFF]/g

/**
 * The form in which two names are compared: a volume may fold case, normalize
 * letters and pass over some characters, so two spellings can be one folder. The
 * way through upper case makes "ſ" an "s", "ς" and "σ" one letter and "ß" and
 * "ss" one name; "ẞ" gets there only from its lower case. Taking two names for
 * one at worst refuses a layout; taking one for two lets a name slip through.
 */
export function nameKey(name: string): string {
  return name.replace(PASSED_OVER, "").normalize("NFC").toLowerCase().toUpperCase().toLowerCase().normalize("NFC")
}

/** UTF-8 bytes sort as code points do, which the UTF-16 units of a string do not. */
function byCodePoint(a: string, b: string): number {
  return Buffer.compare(Buffer.from(a), Buffer.from(b))
}

/** The order names are listed in: by `nameKey`, then by spelling, so that no locale changes it. */
export function compareNames(a: string, b: string): number {
  return byCodePoint(nameKey(a), nameKey(b)) || byCodePoint(a, b)
}

/** Whether a name starts with a dot: the tools pass over such a folder in an area, so it is no project. */
export function isDotName(name: string): boolean {
  return name.startsWith(".")
}

/**
 * Whether a name reads as what it is: with no space around it that a person
 * would not see, no control character and no more bytes than a volume holds.
 */
export function isReadableName(name: string): boolean {
  return name === name.trim() && !CONTROL_CHARACTER.test(name) && Buffer.byteLength(name, "utf8") <= MAX_NAME_BYTES
}

/**
 * Whether a string names one folder or file directly in another and reads as
 * what it is: no path, by the system's separator neither, no `.` or `..`, and no
 * reserved name.
 */
export function isPlainName(name: string): boolean {
  return (
    name !== "" &&
    name !== "." &&
    name !== ".." &&
    !name.includes("/") &&
    !name.includes(sep) &&
    isReadableName(name) &&
    !RESERVED_NAMES.has(nameKey(name))
  )
}
