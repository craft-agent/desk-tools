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

/** The services on which a record has the query as a handle, in the record's order and by its names for them. */
function servicesOfHandle(
  { record }: Person,
  query: string,
  counts: (service: string) => boolean = () => true,
): string[] {
  const found = Object.entries(record.handles).filter(([name, handles]) => {
    if (!counts(name)) return false
    const key = handleKey(name, query)
    return key !== "" && handles.some((handle) => handleKey(name, handle) === key)
  })
  return found.map(([name]) => name)
}

/** Every service on which a record has what `onService` finds it by. */
export function servicesWith(person: Person, query: string, service: string): string[] {
  const byNumber = isNumberOn(service, query)
  return servicesOfHandle(person, query, (name) => name === service || (byNumber && NUMBER_SERVICES.has(name)))
}

/** Everybody who has the query as a handle on the service, a number on any service that goes by numbers. */
export function onService(people: readonly Person[], query: string, service: string): Match[] {
  return people.flatMap((person): Match[] => {
    const services = servicesWith(person, query, service)
    const matched = services.includes(service) ? service : services[0]
    return matched === undefined ? [] : [{ person, matchedBy: "handle", matched }]
  })
}

function byHandle(person: Person, query: string, matchedBy: "handle" | "handle_elsewhere"): Match | undefined {
  const [matched] = servicesOfHandle(person, query)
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

/** Whether no word goes on from a neighbour into what stands beside it, at the letter `edge`. */
function isApart(neighbour: string | undefined, edge: string): boolean {
  if (neighbour === undefined || !WORD_CHARACTER.test(neighbour)) return true
  return UNSPACED_LETTER.test(neighbour) || UNSPACED_LETTER.test(edge)
}

/**
 * Whether a name stands in a text for itself, not as a part of another word.
 * Where the script puts no spaces between words, a neighbour is no hindrance.
 */
export function standsIn(text: string, name: string): boolean {
  const held = spokenKey(text)
  const key = spokenKey(name)
  const letters = [...key]
  if (letters.length === 0) return false
  for (let at = held.indexOf(key); at >= 0; at = held.indexOf(key, at + 1)) {
    const before = [...held.slice(0, at)].at(-1)
    const [after] = held.slice(at + key.length)
    if (isApart(before, letters[0]!) && isApart(after, letters.at(-1)!)) return true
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
