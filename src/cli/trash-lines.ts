import { sumOf } from "../core/items/rows"
import { isoTime } from "../core/items/view"
import type { Doomed, Emptied, EmptyScope, HomeBoxes } from "../core/trash/empty"
import type { TrashHome } from "../core/trash/places"
import type { ShownBox } from "../core/trash/shown"
import { sizeText } from "../core/writes/prompt"
import { visible } from "../entry/visible"

const DAY_LENGTH = "YYYY-MM-DD".length

const CHANGED_MARK = "changed since"
const CHANGED_NOTE = `${CHANGED_MARK}: something was written there after it was let go. Look at it before you agree.`

export function counted(count: number, one: string): string {
  return `${count} ${one}${count === 1 ? "" : "s"}`
}

export function homeName({ path }: TrashHome): string {
  return path === "" ? "the desk's root" : visible(path)
}

/** How many items a run would delete. */
export function doomedCount({ homes }: Doomed): number {
  return homes.reduce((total, { boxes }) => total + boxes.length, 0)
}

/** The size of the items among boxes: a leftover's file has another name, and an empty record holds nothing. */
function itemBytes(boxes: readonly ShownBox[]): number {
  return sumOf(
    boxes.filter(({ state }) => state === "item"),
    "bytes",
  )
}

function boxLine({ from, time, bytes, files, state, replaced, interrupted, changed }: ShownBox): string {
  const day = isoTime(time).slice(0, DAY_LENGTH)
  const marks = [
    replaced && "replaced",
    state !== "item" && state,
    interrupted && "interrupted",
    changed && CHANGED_MARK,
  ].filter(Boolean)
  return `  ${[visible(from), day, sizeText(bytes), counted(files, "file"), ...marks].join("  ")}`
}

/** The one line of the records of people, which names none of them. */
function peopleLine({ home, boxes }: HomeBoxes): string {
  const oldest = boxes.reduce((time, box) => Math.min(time, box.time), Infinity)
  const changed = boxes.filter((box) => box.changed).length
  return [
    `${homeName(home)}: ${counted(boxes.length, "version")} of people's records`,
    sizeText(itemBytes(boxes)),
    `the oldest from ${isoTime(oldest).slice(0, DAY_LENGTH)}`,
    ...(changed > 0 ? [`${changed} ${CHANGED_MARK}`] : []),
  ].join(", ")
}

function homeLines(of: HomeBoxes): string[] {
  if (of.home.people) return [peopleLine(of)]
  const { home, boxes } = of
  const header = `${homeName(home)}: ${counted(boxes.length, "item")}, ${sizeText(itemBytes(boxes))}`
  return [header, ...boxes.map(boxLine)]
}

function listed(heading: string, paths: readonly string[]): string[] {
  return paths.length === 0 ? [] : [heading, ...paths.map((path) => `  ${visible(path)}`)]
}

function notTaken(why: string, count: number): string {
  return `Not taken, since ${why}; delete ${count === 1 ? "it" : "them"} by hand:`
}

const unnamedWhy = (count: number) => (count === 1 ? "nobody knows what it is" : "nobody knows what they are")

const UNREAD_WHY = "not all of it can be read"

/** What a run leaves for the person to delete, by path, under why it does. */
function leftToDelete(why: string, paths: readonly string[]): string[] {
  return listed(notTaken(why, paths.length), paths)
}

/** What a run leaves in the trash of the records of people, by number alone. */
function peopleLeft({ people }: Doomed): string[] {
  if (people === undefined) return []
  const { trash, unknown, unread } = people
  const line = (why: string, count: number) =>
    count === 0 ? [] : [`${notTaken(why, count)} ${count} ${count === 1 ? "entry" : "entries"} in ${visible(trash)}`]
  return [...line(unnamedWhy(unknown), unknown), ...line(UNREAD_WHY, unread)]
}

/**
 * What is said where nothing would go. A name that was spelled wrong must not
 * pass for a record that is deleted, so that nothing is there of it is said
 * wherever all could be read.
 */
function nothingLine({ closed, unlisted, people }: Doomed, { person, olderThan }: EmptyScope): string {
  const isWhole = closed.length === 0 && unlisted.length === 0 && people === undefined && olderThan === undefined
  if (person === undefined || !isWhole) return "Nothing to delete."
  return "Nothing to delete: no version of a record of that name lies there."
}

/** What a run in this scope would delete, and what it leaves alone. */
export function shownLines(doomed: Doomed, scope: EmptyScope): string[] {
  const { homes, unknown, unread, unlisted, closed } = doomed
  const boxes = homes.flatMap((home) => home.boxes)
  const sum = `${counted(boxes.length, "item")} in all, ${sizeText(itemBytes(boxes))}.`
  const places = closed.map((place) => visible(place)).join(", ")
  const them = closed.length === 1 ? "it is" : "they are"
  return [
    ...(homes.length > 0 ? [...homes.flatMap(homeLines), "", sum] : [nothingLine(doomed, scope)]),
    ...(boxes.some(({ changed }) => changed) ? [CHANGED_NOTE] : []),
    ...(closed.length > 0
      ? [`Closed to this command: ${places}. With --clearance restricted ${them} shown as well.`]
      : []),
    ...listed("Cannot be listed:", unlisted),
    ...leftToDelete(unnamedWhy(unknown.length), unknown),
    ...leftToDelete(UNREAD_WHY, unread),
    ...peopleLeft(doomed),
  ]
}

export function questionFor(doomed: Doomed): string {
  const count = doomedCount(doomed)
  const what = count === 1 ? "this item" : `these ${count} items`
  return `Delete ${what} for good? Type ${count} to agree: `
}

/** Whether the answer to the question agrees: the number that it asks for and nothing else. */
export function isAgreed(answer: string | undefined, doomed: Doomed): boolean {
  return answer?.trim() === String(doomedCount(doomed))
}

/** How a run ended: how much went, and what stayed and why. */
export function endedLines({ items, bytes, stayed, notBegun, interrupted }: Emptied): string[] {
  const each = stayed.map(({ entry, from, why, people }) => {
    const what = people ? "a record of a person" : `${visible(from)} (${visible(entry)})`
    return `  ${what}: ${visible(why)}`
  })
  const rest = notBegun > 0 ? [`  ${counted(notBegun, "item")} not begun, since the run was interrupted`] : []
  return [
    `Deleted ${counted(items, "item")}, ${sizeText(bytes)}.`,
    ...(each.length > 0 || rest.length > 0 || interrupted ? ["Stayed:", ...each, ...rest] : []),
  ]
}
