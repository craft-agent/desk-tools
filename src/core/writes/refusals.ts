import { isRefusal, ToolError } from "../errors"

/** What stops one item of a call; `path` is as the call gave it. */
type Refusal = { path: string; error: ToolError }

/**
 * Fails where an item was refused: with its own error where it is the only one,
 * else with all of them in `details.refused`, so that a caller puts a long list
 * right at once. `total` is the number of items in the call.
 */
function refuseAll(refusals: readonly Refusal[], total: number): void {
  const [first] = refusals
  if (first === undefined) return
  if (refusals.length === 1) throw first.error
  const refused = refusals.map(({ path, error }) => {
    const reason = error.details?.reason
    return { path, code: error.code, ...(reason !== undefined && { reason }), message: error.message }
  })
  const message = `${refusals.length} of ${total} items cannot be moved. The first: ${first.error.message}`
  throw new ToolError(first.error.code, message, { details: { ...first.error.details, refused } })
}

/**
 * One stage of a check: every item is judged, and all that the stage refuses is
 * refused together. A failure that is not about one item, `stale` among them, is
 * thrown as it is. `paths` are those of the call, in the order of the items.
 */
export async function judgeAll<T, R>(
  items: readonly T[],
  paths: readonly string[],
  judge: (item: T, path: string) => Promise<R>,
): Promise<R[]> {
  const results: R[] = []
  const refusals: Refusal[] = []
  for (const [index, item] of items.entries()) {
    const path = paths[index]!
    try {
      results.push(await judge(item, path))
    } catch (error) {
      if (!isRefusal(error) || error.code === "stale") throw error
      refusals.push({ path, error })
    }
  }
  refuseAll(refusals, items.length)
  return results
}
