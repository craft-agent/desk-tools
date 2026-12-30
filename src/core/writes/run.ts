import { throwIfAborted } from "../abort"
import { isAbortError, ToolError } from "../errors"
import { walkBudget } from "../items/walk"
import type { TrashPlace } from "../moves/box"
import { realDisk } from "../moves/disk"
import { BusyTrashError, failureOf, staleError } from "../moves/failures"
import { waitForTrashes } from "../moves/lock"
import { lookThrough, WRITE_LIMITS, type Looked } from "./look"
import type { Movable } from "./reach"

/** What moved, and what did not and why, by path. */
export type Moved<T> = { done: T[]; errors?: Record<string, string> }

function notTried(path: string, { trash }: BusyTrashError): ToolError {
  const message = `"${path}" was not tried, since another call is at work in "${trash}". Try again.`
  return new ToolError("upstream_error", message)
}

/**
 * Moves the items of a call one after another. For each, the calls that are at
 * work in its trashes are waited for, then it is looked through once more, right
 * before its own move, and is `stale` where what it holds differs. One that
 * fails does not hold up the others, except that a wait that ends in vain
 * leaves those after it untried. A call that moved nothing fails, with the first
 * error and all of them in `details.errors`. A cancellation is thrown before the
 * next item or ends its wait, never in the middle of a move.
 */
export async function runItems<I extends Movable & Looked, T>(
  items: readonly I[],
  signal: AbortSignal | undefined,
  trashesOf: (item: I) => TrashPlace[],
  move: (item: I) => Promise<T>,
): Promise<Moved<T>> {
  // The entries are one budget for the call; the time starts anew with each look, since a wait is none of it.
  let { entries } = WRITE_LIMITS
  const done: T[] = []
  const errors: Record<string, string> = {}
  let first: ToolError | undefined
  let busy: BusyTrashError | undefined
  for (const item of items) {
    throwIfAborted(signal)
    try {
      if (busy !== undefined) throw notTried(item.path, busy)
      await waitForTrashes(realDisk, trashesOf(item), signal)
      const budget = walkBudget({ entries, ms: WRITE_LIMITS.ms })
      const again = await lookThrough(item, budget, signal).finally(() => void (entries = budget.entries))
      if (again.content !== item.content) throw staleError(item.path)
      done.push(await move({ ...item, ...again }))
    } catch (error) {
      if (isAbortError(error)) throw error
      // Only the wait here throws this one as it is; a move tells of its own.
      if (error instanceof BusyTrashError) busy = error
      const failed = failureOf(error, item.path)
      first ??= failed
      errors[item.path] = `${failed.code}: ${failed.message}`
    }
  }
  if (first === undefined) return { done }
  if (done.length === 0) {
    throw new ToolError(first.code, first.message, { cause: first, details: { ...first.details, errors } })
  }
  return { done, errors }
}
