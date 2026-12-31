import { isRefusal, ToolError, type JsonValue } from "../errors"
import type { ToolContext } from "../tool"
import { problemOf, type RecordProblem } from "./problems"
import { MAX_RECORD_BYTES } from "./read"

/** What a call calls that whose record it is. */
export type RecordNoun = "project" | "person"

const TOO_LARGE: RecordProblem = {
  kind: "too_large",
  where: "",
  detail: `It is larger than ${MAX_RECORD_BYTES / 1024} KiB.`,
}

export function invalid(message: string, reason?: string): ToolError {
  return new ToolError("invalid_argument", message, reason === undefined ? {} : { details: { reason } })
}

/** The refusal of a call that does not name what a field has; `old` is what is there. */
export function oldValueError(message: string, field: string, old: JsonValue): ToolError {
  return new ToolError("invalid_argument", message, { details: { reason: "old_value", field, old } })
}

/** The refusal of what a record cannot hold, naming each problem as a broken record names its own. */
export function unholdableError(problems: readonly RecordProblem[]): ToolError {
  const told = problems.map(({ where, detail }) => (where === "" ? detail : `${where}: ${detail}`)).join(" ")
  return new ToolError("invalid_argument", `A record cannot hold what the call gives. ${told}`, {
    details: { problems: problems.map(problemOf) },
  })
}

/** Refuses a text of a record that no reader would take for its size. */
export function requireWithinLimit(text: string): void {
  if (Buffer.byteLength(text) > MAX_RECORD_BYTES) throw unholdableError([TOO_LARGE])
}

/** The failure of a call for which something is no longer as it was; `what` says what that is. */
export function changedSince(what: string, noun: RecordNoun, cause?: unknown): ToolError {
  const message = `${what} Look at the ${noun} again, then repeat the call.`
  return new ToolError("stale", message, cause === undefined ? {} : { cause })
}

/**
 * The plan of a run. An approved call could run a moment before, so a refusal
 * then says that something has changed since, whatever it says.
 */
export async function approvedPlan<T>(
  ctx: Pick<ToolContext, "described">,
  noun: RecordNoun,
  plan: () => Promise<T>,
): Promise<T> {
  try {
    return await plan()
  } catch (error) {
    if (ctx.described === undefined || !isRefusal(error)) throw error
    throw changedSince("What the approval showed has changed.", noun, error)
  }
}
