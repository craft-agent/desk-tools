import { localDay } from "../core/drafts/name"
import { visible } from "../entry/visible"

/** Lines as a command writes them; nothing at all where there is none. */
export function asText(lines: readonly string[]): string {
  return lines.map((line) => `${line}\n`).join("")
}

/**
 * A text with the time above it, as `YYYY-MM-DD HH:MM:SS` by the machine's own
 * clock, for a log that has no times; an empty text stays empty.
 */
export function datedText(text: string, time: Date): string {
  if (text === "") return ""
  const clock = [time.getHours(), time.getMinutes(), time.getSeconds()].map((part) => String(part).padStart(2, "0"))
  return `${localDay(time)} ${clock.join(":")}\n${text}`
}

export function counted(count: number, one: string): string {
  return `${count} ${one}${count === 1 ? "" : "s"}`
}

export function pathLines(paths: readonly string[]): string[] {
  return paths.map((path) => `  ${visible(path)}`)
}

/** A heading with its paths, or nothing where there is no path. */
export function listed(heading: string, paths: readonly string[]): string[] {
  return paths.length === 0 ? [] : [heading, ...pathLines(paths)]
}

/** What the caller's settings left out, and what a command then does with it. */
export function closedLines(closed: readonly string[], done: string): string[] {
  if (closed.length === 0) return []
  const places = closed.map((place) => visible(place)).join(", ")
  const them = closed.length === 1 ? "it is" : "they are"
  return [`Closed to this command: ${places}. With --clearance restricted ${them} ${done} as well.`]
}
