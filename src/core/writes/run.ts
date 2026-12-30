import { throwIfAborted } from "../abort"
import { isAbortError, ToolError } from "../errors"
import { walkBudget } from "../items/walk"
import { failureOf, staleError } from "../moves/failures"
import { lookThrough, WRITE_LIMITS, type Looked } from "./look"
import type { Movable } from "./reach"

/** What moved, and what did not and why, by path. */
export type Moved<T> = { done: T[]; errors?: Record<string, string> }

/**
 * Moves the items of a call one after another. Each is looked through once more
 * right before its own move and is `stale` where what it holds differs, and one
 * that fails does not hold up the others. A call that moved nothing fails, with
 * the first error and all of them in `details.errors`. A cancellation is thrown
 * before the next item, never in the middle of a move.
 */
export async function runItems<I extends Movable & Looked, T>(
  items: readonly I[],
  signal: AbortSignal | undefined,
  move: (item: I) => Promise<T>,
): Promise<Moved<T>> {
  const budget = walkBudget(WRITE_LIMITS)
  const done: T[] = []
  const errors: Record<string, string> = {}
  let first: ToolError | undefined
  for (const item of items) {
    throwIfAborted(signal)
    try {
      const again = await lookThrough(item, budget, signal)
      if (again.content !== item.content) throw staleError(item.path)
      done.push(await move({ ...item, ...again }))
    } catch (error) {
      if (isAbortError(error)) throw error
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
