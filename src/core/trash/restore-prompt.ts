import type { Measure } from "../items/walk"
import type { Look } from "../moves/identity"
import type { CallDescription, CallFact } from "../tool"
import type { Translations } from "../words"
import type { Landing } from "../writes/destination"
import { itemList, itemsPin, sizeValue } from "../writes/prompt"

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

/** What the pin holds of what lies at a place, which tells a file from one that was written or put there since. */
function identityOf(there: Look | undefined): string[] {
  if (there === undefined) return []
  return [there.kind, there.id, String(there.size), String(there.changed), there.target ?? ""]
}

function replaced(items: readonly Returning[]): CallFact[] {
  const count = items.filter(({ landing }) => landing.over).length
  if (count === 0) return []
  const text = count === 1 ? "{count} file that goes into the trash" : "{count} files that go into the trash"
  return [{ label: "Replaces", value: { text, values: { count } } }]
}

/** How many items hold instructions; each of them is marked on its own line of the list. */
function instructed(items: readonly Returning[]): CallFact[] {
  const count = items.filter(({ instructions }) => instructions.length > 0).length
  if (count === 0) return []
  const text =
    count === 1
      ? "{count} item with files that agents take for instructions"
      : "{count} items with files that agents take for instructions"
  return [{ label: "Instructions", value: { text, values: { count } } }]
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
      ...replaced(items),
      ...instructed(items),
      { label: "Size", value: sizeValue(items.map(({ measured }) => measured)) },
    ],
    text: { label: "Items", body: itemList(listed) },
    pins: { items: itemsPin(pinned) },
  }
}

/** The translations of the words of `desk_trash_restore`. */
export const TRASH_RESTORE_TRANSLATIONS: Translations = {
  ja: {
    "Bring back": "元に戻す",
    "About to bring items back from the trash": "ゴミ箱から項目を戻そうとしています",
    "About to bring {name} back": "{name} を元の場所に戻そうとしています",
    "About to bring several items back": "複数の項目を元の場所に戻そうとしています",
    Count: "件数",
    Replaces: "置き換え",
    "{count} file that goes into the trash": "{count} ファイル（ゴミ箱に移ります）",
    "{count} files that go into the trash": "{count} ファイル（ゴミ箱に移ります）",
    Instructions: "指示ファイル",
    "{count} item with files that agents take for instructions":
      "{count} 項目（エージェントが指示として読むファイルを含む）",
    "{count} items with files that agents take for instructions":
      "{count} 項目（エージェントが指示として読むファイルを含む）",
    "{size} in {files} file": "{size}（{files} ファイル）",
    "{size} in {files} files": "{size}（{files} ファイル）",
    Items: "項目",
  },
}
