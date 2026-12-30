import { posix } from "node:path"
import { MAX_HEADLINE_VALUE_LENGTH } from "../describe"
import type { Measure } from "../items/walk"
import { AUDIENCES, type Audience } from "../layout/audience"
import { nameKey } from "../layout/names"
import type { CallDescription, CallFact } from "../tool"
import { mergeTranslations, type Translations } from "../words"
import type { Destination, Landing } from "../writes/destination"
import { ARRIVAL_TRANSLATIONS, arrivalFacts, identityOf, itemList, itemsPin, sizeValue } from "../writes/prompt"
import { intoOf } from "./place"

/** An item of a filing call with all that the checks found of it; `path` is where it lies now. */
export type CheckedItem = {
  path: string
  name: string
  measured: Measure
  pin: string
  toHome: { audience: Audience }
  destination: Destination
  intoNames: number
  landing: Landing
  /** The audience of where it lies, where that of where it goes is wider. */
  widerFrom: Audience | undefined
  /** What of it harnesses take for instructions where it goes to. */
  instructions: string[]
}

/**
 * The old audiences of the items that reach a wider one, and the new one, which
 * the place they go into has. Where an old one is the new one, the word alone
 * would read as if nothing changed.
 */
function widened(items: readonly CheckedItem[], to: Audience): CallFact[] {
  const old = AUDIENCES.filter((audience) => items.some(({ widerFrom }) => widerFrom === audience))
  if (old.length === 0) return []
  const from = old.join(", ")
  const value = old.includes(to) ? { text: "{from} → {to}, others than now", values: { from, to } } : `${from} → ${to}`
  return [{ label: "Wider audience", value }]
}

function cutLinks(items: readonly CheckedItem[]): CallFact[] {
  const count = items.reduce((total, { measured }) => total + measured.linksCut.total, 0)
  if (count === 0) return []
  const text =
    count === 1 ? "{count} link that may lead nowhere afterwards" : "{count} links that may lead nowhere afterwards"
  return [{ label: "Links", value: { text, values: { count } } }]
}

/** The place in full where the headline would cut it: two drafts can differ in the last word of their names alone. */
function wholePlace(into: string): CallFact[] {
  return Array.from(into).length > MAX_HEADLINE_VALUE_LENGTH ? [{ label: "Into", value: into }] : []
}

/** How many folders are made for all items together; one that several need is made once. */
function newFolders(items: readonly CheckedItem[]): CallFact[] {
  const count = new Set(items.flatMap(({ landing }) => landing.missing.map(nameKey))).size
  return count === 0 ? [] : [{ label: "New folders", value: String(count) }]
}

export function describeFiling(items: readonly CheckedItem[]): CallDescription {
  const only = items.length === 1 ? items[0] : undefined
  const { toHome } = items[0]!
  const into = intoOf(items[0]!)
  const listed = items.map(({ path, measured, destination, intoNames, landing, widerFrom, instructions }) => ({
    path,
    kind: measured.kind,
    bytes: measured.bytes,
    to: posix.join(...destination.names.slice(intoNames)),
    wider: widerFrom !== undefined,
    replaces: landing.over !== undefined,
    instructions: instructions.length > 0,
    links: measured.linksCut.total > 0,
    newFolder: landing.missing.length > 0,
  }))
  // The folder that the way starts at is in it, since another one under its name would be another place.
  const pinned = items.map(({ path, pin, destination, landing }) => ({
    path,
    pin: JSON.stringify([destination.path, destination.baseId, pin, identityOf(landing.there)]),
  }))
  return {
    headline: only
      ? { text: "About to move {name} into {place}", values: { name: only.name, place: into } }
      : { text: "About to move several items into {place}", values: { place: into } },
    facts: [
      ...(only ? [] : [{ label: "Count", value: String(items.length) }]),
      ...wholePlace(into),
      ...widened(items, toHome.audience),
      ...arrivalFacts(items),
      ...cutLinks(items),
      ...newFolders(items),
      { label: "Size", value: sizeValue(items.map(({ measured }) => measured)) },
    ],
    text: { label: "Items", body: itemList(listed) },
    pins: { items: itemsPin(pinned) },
  }
}

/** The translations of the words that the prompts of the filing tools share. */
export const FILING_TRANSLATIONS: Translations = mergeTranslations(ARRIVAL_TRANSLATIONS, {
  ja: {
    "About to move {name} into {place}": "{name} を {place} に移そうとしています",
    "About to move several items into {place}": "複数の項目を {place} に移そうとしています",
    Into: "移動先",
    "Wider audience": "公開範囲の拡大",
    "{from} → {to}, others than now": "{from} → {to}（見る相手が変わります）",
    Links: "リンク",
    "{count} link that may lead nowhere afterwards": "{count} 個（移動後に参照先が見つからない可能性あり）",
    "{count} links that may lead nowhere afterwards": "{count} 個（移動後に参照先が見つからない可能性あり）",
    "New folders": "新しいフォルダ",
  },
})
