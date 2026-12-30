import { isToolError, ToolError, type ErrorCode } from "../errors"
import { hasSystemCode } from "../grant/store"
import { isGone, mayNotMake } from "../layout/folders"
import type { Disk } from "./disk"
import { lookAt } from "./identity"

/** Where a file lies that a failed move left out of place: `path` where it was, `at` now. */
export type Lie = { path: string; at: string }

/**
 * What a failed move left behind, by paths from the desk's root. `lies` are
 * files that a look has just found where they are said to be; `unknown` where
 * that look failed.
 */
export type Left = { lies: Lie[]; errors: { path: string; code: string }[]; unknown?: (Lie & { code: string })[] }

/** A trash whose lock other calls held for as long as a call waits. */
export class BusyTrashError extends Error {
  constructor(readonly trash: string) {
    super(`Another call is at work in "${trash}". Try again.`)
  }
}

const REFUSAL_CODES = {
  taken: "invalid_argument",
  other_volume: "invalid_argument",
  no_hard_links: "invalid_argument",
  not_writable: "forbidden",
  out_of_reach: "forbidden",
  overlap: "invalid_argument",
} as const satisfies Record<string, ErrorCode>

type Reason = keyof typeof REFUSAL_CODES

const TAKEN_CODES = ["EEXIST", "ENOTEMPTY"]
/** What `rename` says of a destination that is of another kind, and also of a way that is no folder. */
const WRONG_KIND_CODES = ["ENOTDIR", "EISDIR"]
/** By what a `link` says that the volume, or the file, takes no hard link. */
const NO_LINK_CODES = ["EPERM", "ENOTSUP", "EOPNOTSUPP", "EMLINK", "ENOSYS"]

/** The paths a step is about, on the disk, and whether it makes a hard link. */
export type Step = { item: string; to?: string; linking?: boolean }

function refused(reason: Reason, message: string, cause?: unknown): ToolError {
  return new ToolError(REFUSAL_CODES[reason], message, { cause, details: { reason } })
}

export function takenError(path: string, cause?: unknown): ToolError {
  return refused("taken", `"${path}" is taken. Choose another name, or move what is there first.`, cause)
}

export function otherVolumeError(path: string, cause?: unknown): ToolError {
  const message = `"${path}", its destination and its trash do not lie on one volume. Move it with your own tools.`
  return refused("other_volume", message, cause)
}

export function outOfReachError(path: string): ToolError {
  return refused(
    "out_of_reach",
    `The trash "${path}" is no folder of its own. Move what lies there away, then try again.`,
  )
}

export function notALockError(path: string): ToolError {
  return refused("out_of_reach", `"${path}" is no lock of these tools. Move it away, then try again.`)
}

export function crowdedError(path: string): ToolError {
  return new ToolError("upstream_error", `"${path}" holds more entries than any move leaves in a folder of a box.`)
}

export function mountedError(path: string): ToolError {
  const message = `"${path}" lies on another volume than the item it is in, so something is mounted there. It would come along, and whoever empties the trash would empty that volume. Unmount it first.`
  return refused("other_volume", message)
}

export function notWritableError(path: string, cause?: unknown): ToolError {
  const message = `"${path}" cannot be moved: a folder that the move changes may not be written. Change its permissions, then try again.`
  return refused("not_writable", message, cause)
}

export function overlapError(message: string): ToolError {
  return refused("overlap", message)
}

export function staleError(path: string, cause?: unknown): ToolError {
  const message = `"${path}" changed while it was being moved, or is gone. Look at it again, then repeat the call.`
  return new ToolError("stale", message, { cause })
}

export function isTaken(error: unknown): boolean {
  return TAKEN_CODES.some((code) => hasSystemCode(error, code))
}

/** The refusal that an error of the system stands for at this step, else the error as it is. */
export async function explain(
  disk: Disk,
  shown: (path: string) => string,
  error: unknown,
  { item, to, linking }: Step,
): Promise<unknown> {
  if (isToolError(error)) return error
  const is = (codes: string[]) => codes.some((code) => hasSystemCode(error, code))
  if (to !== undefined) {
    if (isTaken(error)) return takenError(shown(to), error)
    if (is(WRONG_KIND_CODES) && (await lookAt(disk, to).catch(() => undefined))) return takenError(shown(to), error)
  }
  if (is(["EXDEV"])) return otherVolumeError(shown(item), error)
  if (linking && is(NO_LINK_CODES)) {
    const message = `The volume of "${shown(item)}" makes no hard link to it, which a move without overwriting needs. Move it with your own tools.`
    return refused("no_hard_links", message, error)
  }
  if (mayNotMake(error)) return notWritableError(shown(item), error)
  return isGone(error) ? staleError(shown(item), error) : error
}

/** What a failure is told by: the system's code, whose message can hold paths and what a link says. */
export function codeOf(error: unknown): string {
  const code = error instanceof Error && "code" in error ? error.code : undefined
  return typeof code === "string" ? code : "an unexpected error"
}

/** Why a step failed where that is no refusal, for a message that goes on with it. */
export function whyOf(error: unknown): string {
  return error instanceof BusyTrashError ? `another call is at work in "${error.trash}". Try again` : codeOf(error)
}

/** The failure of what the desk names `path`: a refusal as it is, anything else by its code. */
export function failureOf(error: unknown, path: string): ToolError {
  if (isToolError(error)) return error
  return new ToolError("upstream_error", `"${path}" could not be moved: ${whyOf(error)}.`, { cause: error })
}

/**
 * The error of a failed move of what the desk names `path`, with what could not
 * be taken back and where each file lies now.
 */
export function told(error: unknown, path: string, { lies, errors, unknown = [] }: Left): ToolError {
  const refusal = failureOf(error, path)
  if (lies.length === 0 && errors.length === 0 && unknown.length === 0) return refusal
  const message = [
    refusal.message,
    ...errors.map((failed) => `A step back failed at "${failed.path}": ${failed.code}.`),
    ...lies.map((left) => `A file of "${left.path}" lies at "${left.at}".`),
    ...unknown.map((left) => `Whether a file of "${left.path}" lies at "${left.at}" cannot be told: ${left.code}.`),
  ].join(" ")
  return new ToolError(refusal.code, message, {
    cause: refusal.cause ?? error,
    details: { ...refusal.details, ...(lies.length > 0 && { lies }) },
  })
}
