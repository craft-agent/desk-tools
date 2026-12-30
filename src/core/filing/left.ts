import { lstat } from "node:fs/promises"
import { join, posix } from "node:path"
import { z } from "zod"
import { countSchema, isIncomplete } from "../items/fields"
import { measure, walkBudget, type WalkBudget } from "../items/walk"
import { isGone } from "../layout/folders"
import { unmakeWay, type Made } from "../writes/destination"
import { WRITE_LIMITS } from "../writes/look"
import type { FromInbox, Movable } from "../writes/reach"
import { requireWay, type Way } from "../writes/way"

const remainsShape = {
  files: countSchema.describe("The number of everything left in it that is no folder."),
  bytes: countSchema.describe("The size of everything left in it."),
  incomplete: z
    .literal(true)
    .optional()
    .describe("Not all of it could be looked through: the numbers can be too small."),
}

export const leftSchema = z.object({ draft: z.string().describe("The draft, from the desk's root."), ...remainsShape })

export const leftItemSchema = z.object({
  item: z.string().describe("The item of the inbox, from the desk's root."),
  ...remainsShape,
})

/** What stays in one draft. */
export type LeftInDraft = z.infer<typeof leftSchema>

/** What stays in one item of the inbox. */
export type LeftInItem = z.infer<typeof leftItemSchema>

type Remains = Omit<LeftInDraft, "draft">

/** An item that was taken from a draft. */
type Taken = Pick<Movable, "home" | "from" | "way">

/** A folder that something was taken from, by its path from the desk's root and on the disk, with the way down to it. */
type Source = { path: string; at: string; way: Way }

/** An item of the inbox that something was taken from, with the folders in it that lay on the way of what was taken. */
type Holder = Source & { onWay: Map<string, Made> }

function draftOf({ home, from, way }: Taken): Source {
  // `from` leads from the home: the drafts folder, the draft's own folder, and what lies in it.
  const names = from.split("/").slice(0, 2)
  const at = join(home.at, ...names)
  return {
    path: posix.join(home.path, ...names),
    at,
    way: way.slice(0, way.findIndex((folder) => folder.at === at) + 1),
  }
}

async function remainsIn({ path, at, way }: Source, budget: WalkBudget, signal?: AbortSignal): Promise<Remains> {
  try {
    await requireWay(way, path)
    // What was walked by way of a link is nobody's to be told, so the way is asked again after the walk.
    const measured = await measure(at, budget, { signal })
    await requireWay(way, path)
    if (measured !== undefined) {
      const bytes = Math.min(measured.bytes, Number.MAX_SAFE_INTEGER)
      const whole = !isIncomplete(measured) && bytes === measured.bytes
      return { files: measured.files, bytes, ...(!whole && { incomplete: true as const }) }
    }
  } catch {
    // The moves are done by then, so nothing that goes wrong here fails the call.
  }
  return { files: 0, bytes: 0, incomplete: true }
}

/** What stays in each draft that an item was taken from, in the order of the items, measured with one budget. */
export async function leftInDrafts(taken: readonly Taken[], signal?: AbortSignal): Promise<LeftInDraft[]> {
  const drafts = new Map(taken.map(draftOf).map((draft) => [draft.path, draft]))
  const budget = walkBudget(WRITE_LIMITS)
  const left: LeftInDraft[] = []
  for (const draft of drafts.values()) left.push({ draft: draft.path, ...(await remainsIn(draft, budget, signal)) })
  return left
}

/** Whether nothing lies at a path; what cannot be looked at may still be there. */
async function isNothingAt(at: string): Promise<boolean> {
  return lstat(at).then(() => false, isGone)
}

/** The items of the inbox that things were taken out of, in the order of the things. */
function holdersOf(taken: readonly Pick<FromInbox, "path" | "way" | "holder">[]): Holder[] {
  const holders = new Map<string, Holder>()
  for (const { path, way, holder } of taken) {
    if (holder === undefined) continue
    const top = way.findIndex((folder) => folder.at === holder.at)
    const found = holders.get(holder.path) ?? { ...holder, way: way.slice(0, top + 1), onWay: new Map() }
    const names = path.split("/")
    const depth = holder.path.split("/").length
    for (let index = top; index < way.length; index += 1) {
      const folder = names.slice(0, depth + index - top).join("/")
      found.onWay.set(folder, { path: folder, way: way.slice(0, index + 1) })
    }
    holders.set(holder.path, found)
  }
  return [...holders.values()]
}

/**
 * Takes away the folder of each item of the inbox in which no file is left, with
 * the folders on the way of what was taken that are empty by then, and measures
 * what stays in the others, with one budget. A list that would be empty is left
 * out.
 */
export async function leftInItems(
  taken: readonly Pick<FromInbox, "path" | "way" | "holder">[],
  signal?: AbortSignal,
): Promise<{ left_in_items?: LeftInItem[]; emptied?: string[] }> {
  const budget = walkBudget(WRITE_LIMITS)
  const left: LeftInItem[] = []
  const emptied: string[] = []
  for (const holder of holdersOf(taken)) {
    const remains = await remainsIn(holder, budget, signal)
    if (remains.files === 0 && !remains.incomplete) {
      // Outermost first, as folders are made, so that the innermost goes first.
      const folders = [...holder.onWay.values()].sort((a, b) => a.way.length - b.way.length)
      if ((await unmakeWay(folders)).includes(holder.path)) {
        emptied.push(holder.path)
        continue
      }
    }
    // Another program can have taken it away by now.
    if (!(await isNothingAt(holder.at))) left.push({ item: holder.path, ...remains })
  }
  return { ...(left.length > 0 && { left_in_items: left }), ...(emptied.length > 0 && { emptied }) }
}
