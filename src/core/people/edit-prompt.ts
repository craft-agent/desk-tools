import type { CallDescription } from "../tool"
import type { Translations } from "../words"
import { itemsPin } from "../writes/prompt"
import { otherFacts, type Others } from "./ensure-prompt"

/** What a call will change of a person's record, as its prompt shows it. */
export type EditShown = Others & {
  person: string
  /** The name to use in a text, as the record has it now. */
  name: string
  changed: readonly string[]
  /** What goes and what comes, by field. */
  changes: string
  /** What tells the record that is replaced and the one that replaces it. */
  found: readonly string[]
}

/**
 * The description of a call. A native plugin pins it, so a call whose record
 * has changed since the prompt fails as `stale`.
 */
export function describeEdit({ person, name, changed, changes, shared, broken, found }: EditShown): CallDescription {
  return {
    headline: { text: "About to change what is recorded of {person}", values: { person } },
    facts: [
      { label: "Name", value: name },
      { label: "Fields", value: changed.join(", ") },
      ...otherFacts({ shared, broken }),
    ],
    text: { label: "Changes", body: changes },
    pins: { items: itemsPin([{ path: person, pin: JSON.stringify([shared, broken, ...found]) }]) },
  }
}

/** The translations of the words of `desk_person_edit`. */
export const PERSON_EDIT_TRANSLATIONS: Translations = {
  ja: {
    "Change what is recorded of a person": "人の記録を変更する",
    "About to change what is recorded of a person": "人の記録内容を変更しようとしています",
    "About to change what is recorded of {person}": "{person} の記録を変更しようとしています",
    Name: "名前",
    Fields: "変更する項目",
    "Same name or handle": "名前や連絡先が同じ人",
    "Broken records": "読めない記録",
    Changes: "変更内容",
  },
}
