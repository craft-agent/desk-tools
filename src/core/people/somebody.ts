import { ToolError } from "../errors"
import { spokenKey } from "../records/names"
import { invalid } from "../records/refusals"
import type { Person } from "./folder"
import { onService } from "./match"

export type Handle = { service: string; handle: string }

/** What a call brings to a record that could be somebody else's. */
export type Brought = { names: readonly string[]; handles: readonly Handle[] }

/** The other people who have something of what a call brings, and what a refusal says of each. */
export type Somebody = { people: string[]; told: string[] }

export function handlesOf(handles: Readonly<Record<string, readonly string[]>> = {}): Handle[] {
  return Object.entries(handles).flatMap(([service, list]) => list.map((handle) => ({ service, handle })))
}

/**
 * Who among `others` has a whole name or a handle that is brought. It names
 * their records and never a handle, nor anything that the call did not give.
 */
export function somebodyElse(others: readonly Person[], { names, handles }: Brought): Somebody {
  const found = new Set<string>()
  const told = new Set<string>()
  const tell = (people: readonly string[], sentence: (those: string) => string) => {
    if (people.length === 0) return
    for (const person of people) found.add(person)
    told.add(sentence(people.join(", ")))
  }
  for (const given of new Map(names.map((name) => [spokenKey(name), name])).values()) {
    const key = spokenKey(given)
    const named = others.filter(({ record }) => record.names.some((name) => spokenKey(name) === key))
    tell(
      named.map(({ person }) => person),
      (those) => `"${given}" is a name of ${those} already.`,
    )
  }
  for (const { service, handle } of handles) {
    const holders = onService(others, handle, service).map(({ person }) => person.person)
    tell(holders, (those) => `The handle that the call gives for ${service} is that of ${those} already.`)
  }
  return { people: [...found], told: [...told] }
}

export function somebodyError({ people, told }: Somebody): ToolError {
  const message = `${told.join(" ")} Change that record where it is the same person, or say another_person: true where your person says that these are two.`
  return new ToolError("invalid_argument", message, { details: { reason: "somebody_has_it", people } })
}

/** Refuses to record as their own person somebody beside the one that is. `another_person` does not help there. */
export function requireNoOtherSelf(others: readonly Person[]): void {
  const self = others.find(({ record }) => record.self)
  if (self !== undefined) throw invalid(`"${self.person}" is recorded as your person already.`)
}
