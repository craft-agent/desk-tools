import { compareNames } from "../layout/names"
import { spokenKey } from "../records/names"
import type { Person } from "./folder"
import { handleKey, isNumberOn, NUMBER_SERVICES, serviceKey } from "./handles"

/**
 * How a person was found. The first three are whole matches, of which the
 * earlier one is told where several hold, and the last two are hints.
 */
export const MATCH_KINDS = ["handle", "name", "file", "handle_elsewhere", "part_of_a_name"] as const

export type Match = {
  person: Person
  matchedBy: (typeof MATCH_KINDS)[number]
  /** The name that matched, or the service of the handle that did; never the handle. */
  matched?: string
}

export type Meant = {
  matches: Match[]
  /** Names that hold the query, of people who are not among whole matches. */
  others: string[]
}

/** A letter of a script that is written without spaces between words. */
const UNSPACED_LETTER =
  /(?=\p{L})[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Thai}\p{scx=Lao}\p{scx=Khmer}\p{scx=Myanmar}]/u

/** What a word goes on with. */
const WORD_CHARACTER = /[\p{L}\p{M}\p{N}]/u

const MIN_PART_CHARACTERS = 2

const MAX_OTHERS = 20

function serviceOfHandle(
  { record }: Person,
  query: string,
  counts: (service: string) => boolean = () => true,
): string | undefined {
  const found = Object.entries(record.handles).find(([name, handles]) => {
    if (!counts(name)) return false
    const key = handleKey(name, query)
    return key !== "" && handles.some((handle) => handleKey(name, handle) === key)
  })
  return found?.[0]
}

/** Everybody who has the query as a handle on the service, a number on any service that goes by numbers. */
export function onService(people: readonly Person[], query: string, service: string): Match[] {
  const byNumber = isNumberOn(service, query)
  return people.flatMap((person): Match[] => {
    const matched =
      serviceOfHandle(person, query, (name) => name === service) ??
      (byNumber ? serviceOfHandle(person, query, (name) => NUMBER_SERVICES.has(name)) : undefined)
    return matched === undefined ? [] : [{ person, matchedBy: "handle", matched }]
  })
}

function byHandle(person: Person, query: string, matchedBy: "handle" | "handle_elsewhere"): Match | undefined {
  const matched = serviceOfHandle(person, query)
  return matched === undefined ? undefined : { person, matchedBy, matched }
}

function byNameOrFile(person: Person, query: string): Match | undefined {
  const key = spokenKey(query)
  if (key === "") return undefined
  const name = person.record.names.find((candidate) => spokenKey(candidate) === key)
  if (name !== undefined) return { person, matchedBy: "name", matched: name }
  return spokenKey(person.person) === key ? { person, matchedBy: "file" } : undefined
}

/**
 * Those the query names as a whole. Where the call says a service, whose
 * handles have been looked through, a handle on another one is a hint, and is
 * told only where no name and no file matches.
 */
function wholeMatches(people: readonly Person[], query: string, service: string | undefined): Match[] {
  if (service === undefined) {
    return people.flatMap((person) => byHandle(person, query, "handle") ?? byNameOrFile(person, query) ?? [])
  }
  const named = people.flatMap((person) => byNameOrFile(person, query) ?? [])
  if (named.length > 0) return named
  return people.flatMap((person) => byHandle(person, query, "handle_elsewhere") ?? [])
}

function startsAWord(name: string, key: string): boolean {
  for (let at = name.indexOf(key); at >= 0; at = name.indexOf(key, at + 1)) {
    const before = [...name.slice(0, at)].at(-1)
    if (before === undefined || !WORD_CHARACTER.test(before) || UNSPACED_LETTER.test(before)) return true
  }
  return false
}

function partMatches(people: readonly Person[], query: string): Match[] {
  const key = spokenKey(query)
  const unspaced = UNSPACED_LETTER.test(key)
  if (!unspaced && [...key].length < MIN_PART_CHARACTERS) return []
  const holds = (name: string) => (unspaced ? spokenKey(name).includes(key) : startsAWord(spokenKey(name), key))
  return people.flatMap((person): Match[] => {
    const name = person.record.names.find(holds)
    return name === undefined ? [] : [{ person, matchedBy: "part_of_a_name", matched: name }]
  })
}

function namesBeside(parts: readonly Match[], matches: readonly Match[]): string[] {
  const matched = new Set(matches.map(({ person }) => person))
  const names = parts.filter(({ person }) => !matched.has(person)).map((part) => part.matched!)
  return [...new Set(names)].sort(compareNames).slice(0, MAX_OTHERS)
}

/**
 * Whom a query can mean. With a service, everybody who has it as a handle
 * there, and nothing else is looked at where that is somebody. Else everybody
 * it names as a whole, with the names of others that hold it beside them; and
 * only where that is nobody, the hints.
 */
export function personsMeant(people: readonly Person[], query: string, service?: string): Meant {
  if (service !== undefined) {
    const there = onService(people, query, serviceKey(service))
    if (there.length > 0) return { matches: there, others: [] }
  }
  const whole = wholeMatches(people, query, service)
  const parts = partMatches(people, query)
  if (whole.length === 0) return { matches: parts, others: [] }
  const isHint = whole[0]!.matchedBy === "handle_elsewhere"
  return { matches: whole, others: isHint ? [] : namesBeside(parts, whole) }
}
