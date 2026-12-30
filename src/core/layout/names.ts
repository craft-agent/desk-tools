import { sep } from "node:path"

/** The longest name a folder or a file can have on the usual volumes, in bytes of UTF-8. */
export const MAX_NAME_BYTES = 255

/** A path separator, or a control character that could forge a line wherever the name is shown. */
const NOT_IN_A_NAME = /[/\p{Cc}]/u

/**
 * The folder harnesses read skills from, so whatever a job holds there would be
 * loaded as one, and the folder git keeps a repository's history in.
 */
const RESERVED_NAMES: ReadonlySet<string> = new Set([".agents", ".git"])

/**
 * The form in which two names are compared: a volume may fold case and
 * normalize letters, so two spellings can be one folder. The way through upper
 * case makes "ſ" an "s", "ς" and "σ" one letter and "ß" and "ss" one name; "ẞ"
 * gets there only from its lower case. Taking two names for one at worst
 * refuses a layout; taking one for two lets a name slip through.
 */
export function nameKey(name: string): string {
  return name.normalize("NFC").toLowerCase().toUpperCase().toLowerCase().normalize("NFC")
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
 * Whether a string names one folder or file directly in another and reads as
 * what it is: no path, by the system's separator neither, no `.` or `..`, no
 * space around it that a person would not see, and no reserved name.
 */
export function isPlainName(name: string): boolean {
  return (
    name !== "" &&
    name !== "." &&
    name !== ".." &&
    name === name.trim() &&
    !NOT_IN_A_NAME.test(name) &&
    !name.includes(sep) &&
    Buffer.byteLength(name, "utf8") <= MAX_NAME_BYTES &&
    !RESERVED_NAMES.has(nameKey(name))
  )
}
