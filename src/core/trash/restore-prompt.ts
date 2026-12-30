import type { Measure } from "../items/walk"
import type { CallDescription } from "../tool"
import { mergeTranslations, type Translations } from "../words"
import type { Landing } from "../writes/destination"
import { ARRIVAL_TRANSLATIONS, arrivalFacts, identityOf, itemList, itemsPin, sizeValue } from "../writes/prompt"

/** An item of a restore with all that the checks found of it. */
export type Returning = {
  path: string
  entry: string
  name: string
  measured: Measure
  pin: string
  landing: Landing
  /** What of it harnesses take for instructions where it goes back to. */
  instructions: string[]
}

export function describeRestore(items: readonly Returning[]): CallDescription {
  const only = items.length === 1 ? items[0] : undefined
  const listed = items.map(({ path, measured, landing, instructions }) => ({
    path,
    kind: measured.kind,
    bytes: measured.bytes,
    replaces: landing.over !== undefined,
    instructions: instructions.length > 0,
  }))
  const pinned = items.map(({ path, entry, pin, landing }) => ({
    path,
    pin: JSON.stringify([entry, pin, identityOf(landing.there)]),
  }))
  return {
    headline: only
      ? { text: "About to bring {name} back", values: { name: only.name } }
      : { text: "About to bring several items back" },
    facts: [
      ...(only ? [] : [{ label: "Count", value: String(items.length) }]),
      ...arrivalFacts(items),
      { label: "Size", value: sizeValue(items.map(({ measured }) => measured)) },
    ],
    text: { label: "Items", body: itemList(listed) },
    pins: { items: itemsPin(pinned) },
  }
}

/** The translations of the words of `desk_trash_restore`. */
export const TRASH_RESTORE_TRANSLATIONS: Translations = mergeTranslations(ARRIVAL_TRANSLATIONS, {
  ja: {
    "Bring back": "元に戻す",
    "About to bring items back from the trash": "ゴミ箱から項目を戻そうとしています",
    "About to bring {name} back": "{name} を元の場所に戻そうとしています",
    "About to bring several items back": "複数の項目を元の場所に戻そうとしています",
  },
})
