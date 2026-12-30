import { join } from "node:path"
import type { AreaProjects } from "../layout/desk"
import { folderAt } from "../layout/folders"
import { readRecord } from "../moves/box"
import type { Disk } from "../moves/disk"
import type { TrashHome } from "./places"

/**
 * What the caller is told of something in a home's trash: it as it is, nothing
 * at all, only that the trash holds what is not named, or only that something
 * of an area is closed.
 */
type Verdict = "told" | "untold" | "veiled" | { closed: string }

/** What of one or more trashes the caller is not told one by one. */
export type Untold = { closed: Set<string>; veiled: boolean }

/** An `Untold` in which nothing is noted yet. */
export function noneUntold(): Untold {
  return { closed: new Set(), veiled: false }
}

function verdictOf({ tells, veiled, only }: TrashHome, from: string | undefined): Verdict {
  if (tells === undefined) return "told"
  const told = from === undefined ? "unclear" : tells(from)
  if (told === "unclear") {
    if (only !== undefined) return "untold"
    return veiled ? "veiled" : "told"
  }
  if ("closed" in told) return told
  return only === undefined || told.project === only ? "told" : "untold"
}

/** Judges a box of a home by its record, and looks at nothing else of it. */
export async function judgeBox(disk: Disk, home: TrashHome, name: string, signal?: AbortSignal): Promise<Verdict> {
  if (home.tells === undefined) return "told"
  const box = { trash: home.trash, at: join(home.trash.at, name) }
  const record = await readRecord(disk, box, signal)
  // Another call can have taken the box away since the trash was listed, and then there is nothing to tell.
  if (record === undefined && (await folderAt(box.at)) === undefined) return "untold"
  return verdictOf(home, record?.from)
}

/** Judges what lies in a trash and is no box, which has no record that says whose it is. */
export function judgeStray(home: TrashHome): Verdict {
  return verdictOf(home, undefined)
}

/** Whether something is told; else notes in `untold` what is said instead. */
export function noteUntold(untold: Untold, verdict: Verdict): boolean {
  if (verdict === "veiled") untold.veiled = true
  else if (typeof verdict === "object") untold.closed.add(verdict.closed)
  return verdict === "told"
}

/** The areas as `leftOut` takes them, where something in the `closed` ones was left out as well. */
export function withClosed(areas: readonly AreaProjects[], closed: ReadonlySet<string>): AreaProjects[] {
  return areas.map((entry) => (closed.has(entry.area.name) ? { ...entry, leftOut: true } : entry))
}
