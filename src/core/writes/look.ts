import { createHash } from "node:crypto"
import { ToolError } from "../errors"
import { pathIn, withinPathBytes } from "../items/fields"
import type { GitTie } from "../items/git-ties"
import { kindOf } from "../items/kind"
import { noPermission, type ItemPlace } from "../items/places"
import { sumOf } from "../items/rows"
import {
  measure,
  walkBudget,
  type Counted,
  type Measure,
  type Placed,
  type WalkBudget,
  type WalkLimits,
} from "../items/walk"
import { folderId, isDenied } from "../layout/folders"
import { realDisk } from "../moves/disk"
import { mountedError, staleError } from "../moves/failures"
import { lookAt, type Identity } from "../moves/identity"
import type { Movable } from "./reach"
import { judgeAll } from "./refusals"
import { requireWay } from "./way"

/** What a write looks through each time it checks, as docs/conventions.md gives it: 50,000 entries and 5 seconds. */
export const WRITE_LIMITS: WalkLimits = { entries: 50_000, ms: 5_000 }

/** The most items of one write, as docs/conventions.md gives it. */
export const MAX_ITEMS = 50

/**
 * An item as a look through it found it. `content` is a digest of what lies in
 * it, and `pin` one that also takes when each entry last changed; `found` is
 * what tells the item from another when it is moved.
 */
export type Looked = { measured: Measure; pin: string; content: string; found: Identity }

/**
 * What a look through an item needs of it. `judgedAs` and `spellings` are those
 * of `measure`, for an item that a move puts elsewhere.
 */
type Walkable = Pick<Movable, "at" | "path" | "way"> & { judgedAs?: Placed; spellings?: readonly string[] }

const TIE_WORDS: Readonly<Record<GitTie["kind"], string>> = {
  linked_worktree: "a linked worktree",
  has_worktrees: "a repository that has linked worktrees",
  separate_repository: "a folder whose repository lies apart from it",
}

/**
 * Takes the entries of one walk into two digests and finds the first folder that
 * lies on another volume than the item. Times of folders are in neither digest:
 * what lies in one is there by itself.
 */
export function digester() {
  const content = createHash("sha256")
  const pin = createHash("sha256")
  let volume: bigint | undefined
  let mounted: string | undefined
  return {
    add({ path, stats, target }: Counted) {
      const kind = kindOf(stats)
      // Folders are compared with a folder: some file systems give a file another device number than the folder it is in.
      if (kind === "folder") {
        volume ??= stats.dev
        if (stats.dev !== volume) mounted ??= path
      }
      const isFile = kind === "file" || kind === "other"
      const own = [path, kind, folderId(stats), Number(stats.mode)]
      const held = isFile ? [String(stats.size), String(stats.mtimeNs)] : kind === "link" ? [target] : []
      content.update(`${JSON.stringify([...own, ...held])}\n`)
      const changed = kind === "folder" ? [] : [String(stats.ctimeNs)]
      pin.update(`${JSON.stringify([...own, ...held, ...changed])}\n`)
    },
    result: () => ({ content: content.digest("hex"), pin: pin.digest("hex"), mounted }),
  }
}

function tooLargeError(message: string): ToolError {
  return new ToolError("invalid_argument", message, { details: { reason: "too_large" } })
}

function tooLongError(): ToolError {
  const { entries, ms } = WRITE_LIMITS
  const message = `The items hold more than ${entries} entries or take longer than ${ms / 1000} seconds to look through. Move fewer in one call, or a large one with your own tools.`
  return tooLargeError(message)
}

/** Refuses a size that no number can say: a record and a result could not, which would show only once it had moved. */
export function requireSafeSize(bytes: number, path: string): void {
  if (!Number.isSafeInteger(bytes)) {
    throw tooLargeError(`"${path}" holds more bytes than can be said exactly. Move it with your own tools.`)
  }
}

/** Refuses a call whose items together hold more bytes than a number can say. */
export function requireSafeTotal(items: readonly { measured: Pick<Measure, "bytes"> }[]): void {
  const measures = items.map(({ measured }) => measured)
  if (!Number.isSafeInteger(sumOf(measures, "bytes"))) {
    throw tooLargeError("The items hold more bytes together than can be said exactly. Move fewer in one call.")
  }
}

function unreadError(item: string, unread: Measure["unread"]): ToolError {
  const paths = withinPathBytes(unread.items.map((inItem) => pathIn(item, inItem)))
  const message = `There is no permission to look at all of "${item}". Change the permissions, then try again.`
  return new ToolError("forbidden", message, { details: { reason: "unreadable", unread: paths } })
}

function tiedError(item: string, gitTies: Measure["gitTies"]): ToolError {
  const ties = withinPathBytes(gitTies.items.map(({ path, kind }) => ({ path: pathIn(item, path), kind })))
  const named = ties.map(({ path, kind }) => `"${path}" is ${TIE_WORDS[kind]}`).join(", ")
  const message = `"${item}" cannot be moved, since git has tied it to its place: ${named}. Let git move or remove it first.`
  return new ToolError("invalid_argument", message, { details: { reason: "linked_worktree", git_ties: ties } })
}

async function walkItem(
  { at, path, judgedAs, spellings }: Walkable,
  budget: WalkBudget,
  signal: AbortSignal | undefined,
) {
  const digests = digester()
  try {
    const found = await lookAt(realDisk, at)
    const measured = found && (await measure(at, budget, { signal, onEntry: digests.add, judgedAs, spellings }))
    if (found === undefined || measured === undefined) throw staleError(path)
    return { found, measured, ...digests.result() }
  } catch (error) {
    if (isDenied(error)) throw noPermission(path)
    throw error
  }
}

/**
 * Walks an item and refuses it where a move of it would take along what is not
 * its own or break what git keeps, or where not all of it could be seen. The
 * way to it is asked before the walk and after it, and first: what was walked
 * by way of a link is nobody's to be told.
 */
export async function lookThrough(item: Walkable, budget: WalkBudget, signal?: AbortSignal): Promise<Looked> {
  const { path, way } = item
  await requireWay(way, path)
  const walked = await walkItem(item, budget, signal).finally(() => requireWay(way, path))
  const { found, measured, content, pin, mounted } = walked
  if (mounted !== undefined) throw mountedError(pathIn(path, mounted))
  if (measured.ended) throw tooLongError()
  requireSafeSize(measured.bytes, path)
  if (measured.unread.total > 0) throw unreadError(path, measured.unread)
  if (measured.gitTies.total > 0) throw tiedError(path, measured.gitTies)
  return { measured, pin, content, found }
}

/** Looks through every item of a call with one budget, and refuses together all that cannot go. */
export async function lookAll<I extends ItemPlace & Walkable>(
  items: readonly I[],
  paths: readonly string[],
  signal?: AbortSignal,
): Promise<(I & Looked)[]> {
  const budget = walkBudget(WRITE_LIMITS)
  const looked = await judgeAll(items, paths, async (item) => ({
    ...item,
    ...(await lookThrough(item, budget, signal)),
  }))
  requireSafeTotal(looked)
  return looked
}
