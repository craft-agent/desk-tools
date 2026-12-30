import { join, posix } from "node:path"
import { z } from "zod"
import { countSchema, isIncomplete } from "../items/fields"
import { measure, walkBudget, type WalkBudget } from "../items/walk"
import { WRITE_LIMITS } from "../writes/look"
import type { Movable } from "../writes/reach"
import { requireWay, type Way } from "../writes/way"

export const leftSchema = z.object({
  draft: z.string().describe("The draft, from the desk's root."),
  files: countSchema.describe("The number of everything left in it that is no folder."),
  bytes: countSchema.describe("The size of everything left in it."),
  incomplete: z
    .literal(true)
    .optional()
    .describe("Not all of it could be looked through: the numbers can be too small."),
})

/** What stays in one draft. */
export type LeftInDraft = z.infer<typeof leftSchema>

/** An item that was taken from a draft. */
type Taken = Pick<Movable, "home" | "from" | "way">

/** A draft by its path from the desk's root and on the disk, with the way of folders down to it. */
type Draft = { path: string; at: string; way: Way }

function draftOf({ home, from, way }: Taken): Draft {
  // `from` leads from the home: the drafts folder, the draft's own folder, and what lies in it.
  const names = from.split("/").slice(0, 2)
  const at = join(home.at, ...names)
  return {
    path: posix.join(home.path, ...names),
    at,
    way: way.slice(0, way.findIndex((folder) => folder.at === at) + 1),
  }
}

async function leftIn({ path, at, way }: Draft, budget: WalkBudget, signal?: AbortSignal): Promise<LeftInDraft> {
  try {
    await requireWay(way, path)
    // What was walked by way of a link is nobody's to be told, so the way is asked again after the walk.
    const measured = await measure(at, budget, { signal })
    await requireWay(way, path)
    if (measured !== undefined) {
      const bytes = Math.min(measured.bytes, Number.MAX_SAFE_INTEGER)
      const whole = !isIncomplete(measured) && bytes === measured.bytes
      return { draft: path, files: measured.files, bytes, ...(!whole && { incomplete: true as const }) }
    }
  } catch {
    // The moves are done by then, so nothing that goes wrong here fails the call.
  }
  return { draft: path, files: 0, bytes: 0, incomplete: true }
}

/** What stays in each draft that an item was taken from, in the order of the items, measured with one budget. */
export async function leftInDrafts(taken: readonly Taken[], signal?: AbortSignal): Promise<LeftInDraft[]> {
  const drafts = new Map(taken.map(draftOf).map((draft) => [draft.path, draft]))
  const budget = walkBudget(WRITE_LIMITS)
  const left: LeftInDraft[] = []
  for (const draft of drafts.values()) left.push(await leftIn(draft, budget, signal))
  return left
}
