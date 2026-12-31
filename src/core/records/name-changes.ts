import { spokenKey } from "./names"
import { invalid } from "./refusals"

/** What a call that changes a record says of its names. */
export type NameChanges = {
  main_name?: string
  add_names?: readonly string[]
  remove_names?: readonly string[]
}

/** The names that a call brings, the one to use in a text first. */
export function addedNames({ main_name, add_names = [] }: NameChanges): string[] {
  return [...(main_name === undefined ? [] : [main_name]), ...add_names]
}

/** The names of a record that a name takes out: the ones spelled so, else all that it means. */
function meantNames(held: readonly string[], given: string): readonly string[] {
  if (held.includes(given)) return [given]
  const key = spokenKey(given)
  return held.filter((name) => spokenKey(name) === key)
}

/** The names of a record that a call does not take out. */
function keptNames(held: readonly string[], { remove_names = [] }: NameChanges): string[] {
  const taken = new Set(remove_names.flatMap((given) => meantNames(held, given)))
  return held.filter((name) => !taken.has(name))
}

/** The names of a record as a call leaves them. */
export function editedNames(held: readonly string[], args: NameChanges): string[] {
  const { main_name, add_names = [] } = args
  const names = [...keptNames(held, args), ...add_names]
  return main_name === undefined ? names : [main_name, ...names.filter((name) => name !== main_name)]
}

/** Refuses a list of a call that gives one value twice, as `keyOf` tells values apart. */
export function requireOnce(
  given: readonly string[],
  keyOf: (value: string) => string,
  how: "added" | "taken out",
): void {
  const met = new Set<string>()
  for (const value of given) {
    if (met.has(keyOf(value))) throw invalid(`"${value}" is ${how} twice.`)
    met.add(keyOf(value))
  }
}

/** The key of a value that is told apart by how it is spelled. */
export const asGiven = (value: string) => value

/** Refuses a call that adds a value which it takes out too, as `keyOf` tells values apart. */
export function requireNotBoth(
  added: readonly string[],
  removed: readonly string[],
  keyOf: (value: string) => string = asGiven,
): void {
  const out = new Set(removed.map(keyOf))
  const both = added.find((value) => out.has(keyOf(value)))
  if (both !== undefined) throw invalid(`"${both}" is both added and taken out. Leave it out of one of the two.`)
}

/** Refuses a call that names one name twice. */
export function requireNamesOnce(args: NameChanges): void {
  const { remove_names = [] } = args
  const added = addedNames(args)
  requireOnce(added, spokenKey, "added")
  requireOnce(remove_names, asGiven, "taken out")
  requireNotBoth(added, remove_names)
}

/** Refuses a call that takes out a name which the record does not have. */
export function requireNamesTakenOut({ remove_names = [] }: NameChanges, held: readonly string[]): void {
  const name = remove_names.find((given) => meantNames(held, given).length === 0)
  if (name !== undefined) {
    throw invalid(`The record has no name "${name}" to take out. Give one in remove_names as the record has it.`)
  }
}

/** Refuses a call that adds a name which the record has and keeps. */
export function requireNewNames(args: NameChanges, held: readonly string[]): void {
  const kept = keptNames(held, args)
  for (const given of addedNames(args)) {
    // The name to use in a text moves to the front in the spelling that it has.
    if (given === args.main_name && kept.includes(given)) continue
    const there = kept.find((name) => spokenKey(name) === spokenKey(given))
    if (there === undefined) continue
    throw invalid(
      `"${given}" is there already, as "${there}". Take that one out in the same call to spell it another way.`,
    )
  }
}
