import type { Layout } from "../layout/load"
import { compareNames } from "../layout/names"
import { pathIn } from "./fields"
import { itemSpellings, type ItemPlace } from "./places"
import { hasReplacedBytes, MAX_NAMED, measure, READ_LIMITS, walkBudget } from "./walk"
import type { Measure, WalkBudget } from "./walk"

/** A folder whose entries are items: its path from the desk's root, and its entries or `"unread"` where unknown. */
export type ItemFolder<T> = { path: string; entries: () => Promise<T[] | "unread"> }

/** The items of some folders with their measures, and what could not be read in and above them. */
type Scan<T> = {
  found: { entry: T; measured: Measure }[]
  unread: string[]
  unreadTotal: number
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

/** Measures the items of each folder, one after another, so that one budget holds them all. */
export async function scanItems<T extends ItemPlace>(
  layout: Layout,
  folders: readonly ItemFolder<T>[],
  signal: AbortSignal | undefined,
): Promise<Scan<T>> {
  const budget = walkBudget(READ_LIMITS)
  const scan: Scan<T> = { found: [], unread: [], unreadTotal: 0 }
  for (const folder of folders) {
    const entries = await folder.entries()
    let unknown = entries === "unread"
    for (const entry of entries === "unread" ? [] : entries) {
      const measured = await measureListed(layout, entry, budget, signal)
      if (measured === "unseen") unknown = true
      if (typeof measured === "string") continue
      scan.found.push({ entry, measured })
      scan.unread.push(...measured.unread.items.map((path) => pathIn(entry.path, path)))
      scan.unreadTotal += measured.unread.total
    }
    if (unknown) {
      scan.unread.push(folder.path)
      scan.unreadTotal += 1
    }
  }
  return scan
}

/** What a list says of what it could not read; `above` are folders over its items that could not be listed. */
export function unreadOf<T>({ found, unread, unreadTotal }: Scan<T>, above: readonly string[] = []) {
  return {
    unread: [...above, ...unread].sort(compareNames).slice(0, MAX_NAMED),
    unread_total: above.length + unreadTotal,
    ...(found.some(({ measured }) => measured.ended) && { limit_reached: true as const }),
  }
}
