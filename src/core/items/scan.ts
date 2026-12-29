import type { Layout } from "../layout/load"
import { compareNames } from "../layout/names"
import { pathIn, withinPathBytes } from "./fields"
import { itemSpellings, type ItemPlace } from "./places"
import { hasReplacedBytes, isSpent, MAX_NAMED, measure, READ_LIMITS, walkBudget } from "./walk"
import type { Measure, WalkBudget } from "./walk"

/** A folder whose entries are items: its path from the desk's root, and its entries or `"unread"` where unknown. */
export type ItemFolder<T> = { path: string; entries: () => Promise<T[] | "unread"> }

/** The items of some folders with their measures, and what could not be read in and above them. */
type Scan<T> = {
  found: { entry: T; measured: Measure }[]
  /** The paths of the folders that hold no entry. */
  empty: string[]
  unread: string[]
  unreadTotal: number
  /** The budget was spent with entries still to look at, which are in no number. */
  stopped: boolean
}

/** Whether the system refused a call, as against a bug or a cancellation. */
function isSystemError(error: unknown): boolean {
  return error instanceof Error && "syscall" in error
}

/** An item measured, `"gone"` since it was listed, or `"unseen"` where the system does not let it be looked at. */
async function measureListed(
  layout: Layout,
  { at, path, name }: ItemPlace,
  budget: WalkBudget,
  signal: AbortSignal | undefined,
): Promise<Measure | "gone" | "unseen"> {
  try {
    const measured = await measure(at, budget, { signal, spellings: itemSpellings(layout, path) })
    return measured ?? (hasReplacedBytes(name) ? "unseen" : "gone")
  } catch (error) {
    if (!isSystemError(error)) throw error
    return "unseen"
  }
}

/**
 * Measures the items of each folder, one after another, so that one budget
 * holds them all. Once it is spent no further item is looked at, not even once:
 * whoever can send a file decides how many items there are. The folder where it
 * ends and those after it are named as unread, so that a caller can ask for one.
 */
export async function scanItems<T extends ItemPlace>(
  layout: Layout,
  folders: readonly ItemFolder<T>[],
  signal: AbortSignal | undefined,
): Promise<Scan<T>> {
  const budget = walkBudget(READ_LIMITS)
  const scan: Scan<T> = { found: [], empty: [], unread: [], unreadTotal: 0, stopped: false }
  for (const [at, folder] of folders.entries()) {
    const entries = await folder.entries()
    let unknown = entries === "unread"
    if (entries !== "unread" && entries.length === 0) scan.empty.push(folder.path)
    for (const entry of entries === "unread" ? [] : entries) {
      scan.stopped = isSpent(budget)
      if (scan.stopped) break
      const measured = await measureListed(layout, entry, budget, signal)
      if (measured === "unseen") unknown = true
      if (typeof measured === "string") continue
      scan.found.push({ entry, measured })
      scan.unread.push(...measured.unread.items.map((path) => pathIn(entry.path, path)))
      scan.unreadTotal += measured.unread.total
    }
    const unreached = scan.stopped ? folders.slice(at) : unknown ? [folder] : []
    scan.unread.push(...unreached.map(({ path }) => path))
    scan.unreadTotal += unreached.length
    if (scan.stopped) break
  }
  return scan
}

/** What a list says of what it could not read; `above` are folders over its items that could not be listed. */
export function unreadOf<T>({ found, unread, unreadTotal, stopped }: Scan<T>, above: readonly string[] = []) {
  return {
    unread: withinPathBytes([...above, ...unread].sort(compareNames).slice(0, MAX_NAMED)),
    unread_total: above.length + unreadTotal,
    ...((stopped || found.some(({ measured }) => measured.ended)) && { limit_reached: true as const }),
  }
}
