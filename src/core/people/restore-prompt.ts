import type { CallDescription } from "../tool"
import type { Translations } from "../words"
import { itemsPin } from "../writes/prompt"

/** A version that comes back, as its prompt shows it. */
export type Returning = {
  person: string
  /** The first name in the version, absent where it cannot be read. */
  name?: string
  /** When the version was let go. */
  letGo: string
  /** The record that gives way, by its first name, else the name of its file. */
  replaces?: string
  /** The place that the version goes back to, from the desk's root. */
  path: string
  /** What tells the entry and what lies at the place. */
  found: readonly unknown[]
}

export function describeRestore({ person, name, letGo, replaces, path, found }: Returning): CallDescription {
  return {
    headline: { text: "About to bring the record of {person} back", values: { person } },
    facts: [
      ...(name === undefined ? [] : [{ label: "Name", value: name }]),
      { label: "Let go", value: letGo },
      ...(replaces === undefined ? [] : [{ label: "Replaces", value: replaces }]),
    ],
    pins: { items: itemsPin([{ path, pin: JSON.stringify(found) }]) },
  }
}

/** The translations of the words of `desk_person_restore`. */
export const PERSON_RESTORE_TRANSLATIONS: Translations = {
  ja: {
    "Bring the record of a person back": "人の記録を元に戻す",
    "About to bring the record of a person back": "人の記録を元に戻そうとしています",
    "About to bring the record of {person} back": "{person} の記録を元に戻そうとしています",
    Name: "名前",
    "Let go": "ゴミ箱に移した日時",
    Replaces: "置き換え",
  },
}
