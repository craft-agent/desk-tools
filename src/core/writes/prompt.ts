import { createHash } from "node:crypto"
import { posix } from "node:path"
import { HEADLINE_PLACEHOLDER, MAX_TEXT_LENGTH } from "../describe"
import { ToolError } from "../errors"
import type { ItemKind } from "../items/kind"
import { sumOf } from "../items/rows"
import type { Measure } from "../items/walk"
import type { Look } from "../moves/identity"
import type { CallDescription, CallFact, CallValue, ToolOptions } from "../tool"
import type { Translations } from "../words"
import type { Landing } from "./destination"

const UNITS = ["kB", "MB", "GB", "TB", "PB"] as const
/** How many of one unit make the next. */
const UNIT_STEP = 1000

/**
 * What could draw a line or hide part of a name, and so is shown as a mark:
 * what a native prompt marks itself, so that marking it again changes nothing.
 */
const UNSHOWN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}\p{Default_Ignorable_Code_Point}]/gu

/**
 * What a character takes of a chat's message where that is more than its own
 * UTF-16 units: the entity of a chat that is sent HTML, and for `& < >` that of
 * an entity which is escaped once more, as where a chat cannot be told and its
 * text is written for two kinds at once; else two, for the backslash that a
 * Markdown needs before what it reads as markup.
 */
const ENTITY_UNITS: Readonly<Record<string, number>> = { '"': 6, "'": 6, "&": 9, "<": 8, ">": 8 }
const BACKSLASHED = /[\\*_~`|#\-.!()[\]{}+=@]/
/**
 * What a prompt adds to the headline, facts and list: its headings, its blank
 * lines and the notice of what a cut value leaves out, with room for another
 * language's words.
 */
const FRAME_UNITS = 100

export type ListedItem = {
  path: string
  kind: ItemKind
  bytes: number
  /** Where it goes, by its way below a place that the headline names. */
  to?: string
  /** It reaches a wider audience there. */
  wider?: boolean
  replaces?: boolean
  /** It holds files that agents take for instructions where it comes to lie. */
  instructions?: boolean
  /** It holds links that may lead nowhere afterwards. */
  links?: boolean
  /** A folder is made on its way. */
  newFolder?: boolean
}

/** A size by thousands, with a digit after the point below 10 of a unit. */
export function sizeText(bytes: number): string {
  if (bytes < UNIT_STEP) return `${bytes} B`
  let value = bytes / UNIT_STEP
  let unit = 0
  // What rounds to a thousand of a unit is one of the next.
  while (Math.round(value) >= UNIT_STEP && unit < UNITS.length - 1) {
    value /= UNIT_STEP
    unit += 1
  }
  const fine = value.toFixed(1)
  return `${Number(fine) < 10 ? fine : Math.round(value)} ${UNITS[unit]}`
}

/** The size of the items of a call together, with the number of files where it is more than one file alone. */
export function sizeValue(measures: readonly Pick<Measure, "kind" | "bytes" | "files">[]): CallValue {
  const size = sizeText(sumOf(measures, "bytes"))
  const files = sumOf(measures, "files")
  if (measures.length === 1 && measures[0]!.kind === "file") return { text: "{size}", values: { size } }
  return { text: files === 1 ? "{size} in {files} file" : "{size} in {files} files", values: { size, files } }
}

/** A name or a value as a prompt shows it, so that none draws a line of its own. */
function shown(text: string): string {
  return text.replace(UNSHOWN, (character) => {
    const hex = character.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")
    return `<U+${hex}>`
  })
}

/** Stands between an item and where it goes, so no name of the list may hold it as it is. */
const ARROW = "→"

const listed = (name: string) => shown(name).replaceAll(ARROW, "<U+2192>")

/** The items by the folder each lies in, in the order of the first of each, with its size. */
export function itemList(items: readonly ListedItem[]): string {
  const folders = new Map<string, string[]>()
  for (const { path, kind, bytes, to, wider, replaces, instructions, links, newFolder } of items) {
    const folder = posix.dirname(path)
    const slash = kind === "folder" ? "/" : ""
    const name = `${listed(posix.basename(path))}${slash}`
    const way = to === undefined ? "" : ` ${ARROW} ${listed(to)}${slash}`
    const marks = [
      wider && "wider audience",
      replaces && "replace",
      instructions && "instructions",
      links && "links",
      newFolder && "new folder",
    ]
      .filter(Boolean)
      .join(", ")
    const line = `  ${name}${way}  ${kind === "link" ? "link" : sizeText(bytes)}${marks && `  (${marks})`}`
    folders.set(folder, [...(folders.get(folder) ?? []), line])
  }
  return [...folders].flatMap(([folder, lines]) => [`${listed(folder)}/`, ...lines]).join("\n")
}

/** What the pin holds of what lies at a place, which tells a file from one that was written or put there since. */
export function identityOf(there: Look | undefined): string[] {
  if (there === undefined) return []
  return [there.kind, there.id, String(there.size), String(there.changed), there.target ?? ""]
}

/**
 * The facts of the items that a call puts at a place: how many files give way,
 * and how many items hold instructions, each of which is marked in the list.
 */
export function arrivalFacts(items: readonly { landing: Landing; instructions: readonly string[] }[]): CallFact[] {
  const facts: CallFact[] = []
  const replaced = items.filter(({ landing }) => landing.over).length
  if (replaced > 0) {
    const text = replaced === 1 ? "{count} file that goes into the trash" : "{count} files that go into the trash"
    facts.push({ label: "Replaces", value: { text, values: { count: replaced } } })
  }
  const instructed = items.filter(({ instructions }) => instructions.length > 0).length
  if (instructed > 0) {
    const text =
      instructed === 1
        ? "{count} item with files that agents take for instructions"
        : "{count} items with files that agents take for instructions"
    facts.push({ label: "Instructions", value: { text, values: { count: instructed } } })
  }
  return facts
}

/** The translations of the words that the prompts of the calls which put items at a place share. */
export const ARRIVAL_TRANSLATIONS: Translations = {
  ja: {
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

/** A template of a description filled in, each value passed through `of`. */
function filled(text: string, values: Record<string, string | number>, of: (value: string) => string): string {
  return text
    .split(HEADLINE_PLACEHOLDER)
    .map((part, index) => (index % 2 === 0 ? part : of(String(values[part] ?? ""))))
    .join("")
}

/** A value of a headline, quoted as a native prompt quotes it. */
function quoted(value: string): string {
  return `"${shown(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`
}

/** The headline and each fact of a description as a line, in the English words. */
function headLines({ headline, facts }: CallDescription): string[] {
  return [
    ...(headline ? [filled(headline.text, headline.values ?? {}, quoted)] : []),
    ...facts.map(({ label, value }) => {
      const text = typeof value === "string" ? value : filled(value.text, value.values ?? {}, String)
      return `${label}: ${shown(text)}`
    }),
  ]
}

/** A description as plain text, for a form that shows one message. */
export function asMessage(description: CallDescription): string {
  return [headLines(description).join("\n"), description.text?.body ?? ""].join("\n\n")
}

const lengthOf = (text: string) => Array.from(text).length

/**
 * No native prompt of a description is longer than this, whatever chat shows
 * it and however that one escapes: the surface is not known to the tool.
 */
export function promptUnits(description: CallDescription): number {
  const text = [...headLines(description), description.text?.body ?? ""].join("\n")
  return Array.from(text).reduce(
    (units, character) => units + (ENTITY_UNITS[character] ?? (BACKSLASHED.test(character) ? 2 : character.length)),
    FRAME_UNITS,
  )
}

/**
 * Whether a person can read the text of a description whole: no longer than the
 * text of a prompt, and, where `prompt_max_chars` is set, not too long for a
 * chat together with what stands above it.
 */
export function isReadable(description: CallDescription, options?: ToolOptions): boolean {
  const most = options?.prompt_max_chars
  const fits = lengthOf(description.text?.body ?? "") <= MAX_TEXT_LENGTH
  return fits && !(typeof most === "number" && promptUnits(description) > most)
}

/** Refuses a call of so many items whose list a person could not read whole. */
export function requireReadable(description: CallDescription, items: number, options?: ToolOptions): void {
  if (isReadable(description, options)) return
  const message =
    items > 1
      ? `The list of these ${items} items is longer than a person can read in the prompt. Move fewer in one call.`
      : "The list of this item is longer than a person can read in the prompt. Move it with your own tools."
  throw new ToolError("invalid_argument", message, { details: { reason: "too_many" } })
}

/** The pin of a call: one digest over the path and the pin of each item, in order. */
export function itemsPin(items: readonly { path: string; pin: string }[]): string {
  return createHash("sha256")
    .update(JSON.stringify(items.map(({ path, pin }) => [path, pin])))
    .digest("hex")
}

/** Fails as `stale` where the items are not those of the description that the approval of the call rests on. */
export function requireApproved(approved: CallDescription | undefined, now: CallDescription): void {
  if (approved === undefined || approved.pins?.items === now.pins?.items) return
  throw new ToolError("stale", "What the approval showed has changed. Look at the items again, then repeat the call.")
}
