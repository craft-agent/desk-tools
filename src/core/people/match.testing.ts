import type { Person } from "./folder"
import type { Match } from "./match"
import type { PersonRecord } from "./record"

export function person(file: string, names: string[], handles: PersonRecord["handles"] = {}): Person {
  const record = { names, self: false, handles, languages: [], notes: [], projects: [], otherKeys: [] }
  return { person: file, record }
}

/** Each match as the file, how it was found and what matched. */
export function told(matches: readonly Match[]): string[] {
  return matches.map(({ person, matchedBy, matched }) =>
    [person.person, matchedBy, matched].filter((part) => part !== undefined).join(" "),
  )
}
