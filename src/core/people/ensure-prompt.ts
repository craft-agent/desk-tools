import type { CallDescription, CallFact } from "../tool"
import type { Translations } from "../words"
import { itemsPin } from "../writes/prompt"

/** What the prompts of the calls that write a person's record both say of others. */
export type Others = {
  /** The people who have a name or a handle of this one already, where the call says that these are two. */
  shared: readonly string[]
  /** The records that cannot be read, in which the person can stand, from the desk's root. */
  broken: readonly string[]
}

/** What a call will do to the record of a person, as its prompt shows it. */
export type EnsureShown = Others & {
  person: string
  /** The name to use in a text. */
  name: string
  /** The text of the record that the call writes. */
  text?: string
  /** What tells what the call found from what it was. */
  found: readonly (string | null)[]
}

export function otherFacts({ shared, broken }: Others): CallFact[] {
  return [
    ...(shared.length > 0 ? [{ label: "Same name or handle", value: shared.join(", ") }] : []),
    ...(broken.length > 0 ? [{ label: "Broken records", value: broken.join(", ") }] : []),
  ]
}

/**
 * The description of a call. A native plugin pins it, so a call that finds
 * something else than the prompt showed fails as `stale`.
 */
export function describeEnsure({ person, name, shared, broken, text, found }: EnsureShown): CallDescription {
  const headline = text === undefined ? "{person} is recorded already" : "About to record {person}"
  return {
    headline: { text: headline, values: { person } },
    facts: [{ label: "Name", value: name }, ...otherFacts({ shared, broken })],
    ...(text !== undefined && { text: { label: "Record", body: text } }),
    pins: { items: itemsPin([{ path: person, pin: JSON.stringify([text, shared, broken, found]) }]) },
  }
}

/** The translations of the words of `desk_person_ensure`. */
export const PERSON_ENSURE_TRANSLATIONS: Translations = {
  ja: {
    "Record a person": "人を記録する",
    "About to record a person": "人の記録を作成しようとしています",
    "About to record {person}": "{person} の記録を作成しようとしています",
    "{person} is recorded already": "{person} はすでに記録されています",
    Name: "名前",
    "Same name or handle": "名前や連絡先が同じ人",
    "Broken records": "読めない記録",
    Record: "記録",
  },
}
