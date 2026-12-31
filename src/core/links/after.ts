import { isAbortError, isToolError } from "../errors"
import { openDesk } from "../layout/desk"
import { whyOf } from "../moves/failures"
import type { ToolContext } from "../tool"
import { linksAnswer, linksSchema, type LinksAnswer } from "./answer"
import { orderLinks, type LinksArgs } from "./order"

/** Under which `errors` says that putting the links in order failed as a whole. */
const WHOLE = "*"

/** The `links` of a result of a call that writes a record. */
export const linksAfterSchema = linksSchema
  .optional()
  .describe(
    "What became of the links to clones when they were put in order after the record was written, in this project and in those that the change takes a repository from or gives one to; there only where a link was made, replaced or removed, or cannot be, or is there although another project has the repository, or something failed.",
  )

/**
 * Puts the links in order after a call has written a project's record, on a
 * desk that is opened anew so that it has the record. It fails no call, since
 * the record is written: what goes wrong stands in `errors`. `undefined` where
 * nothing was changed, taken, elsewhere or failed, and where the call was
 * cancelled, which leaves the links to the next one.
 */
export async function linksAfterWrite(
  ctx: ToolContext,
  initCommand: string,
  args: LinksArgs,
): Promise<LinksAnswer | undefined> {
  try {
    const answer = linksAnswer(await orderLinks(await openDesk(ctx, initCommand), args, { signal: ctx.signal }))
    const { made, replaced, removed, taken, elsewhere, errors } = answer
    return [made, replaced, removed, taken, elsewhere, errors].some(Boolean) ? answer : undefined
  } catch (error) {
    if (isAbortError(error) || ctx.signal?.aborted) return undefined
    // Of an error of the system the code alone, since its message holds paths.
    const why = isToolError(error) ? `${error.code}: ${error.message}` : `internal_error: ${whyOf(error)}`
    return { errors: { [WHOLE]: why } }
  }
}
