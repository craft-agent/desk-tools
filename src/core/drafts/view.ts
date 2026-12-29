import { z } from "zod"
import { ToolError } from "../errors"
import { hasSystemCode } from "../grant/store"
import { countSchema, daysThatApply, itemKindSchema, pathIn } from "../items/fields"
import { GIT_TIE_KINDS } from "../items/git-ties"
import { itemSpellings } from "../items/places"
import { isSystemFile, keepFirst, measure, READ_LIMITS, walkBudget, type Measure, type Met } from "../items/walk"
import { openDesk, type Desk } from "../layout/desk"
import { compareNames } from "../layout/names"
import type { ToolContext } from "../tool"
import { describeDraft, isoTime } from "./draft"
import { draftAt, type DraftEntry } from "./places"

/** How deep a tree is shown unless asked, and the most when asked, as docs/conventions.md gives them. */
export const DEFAULT_DEPTH = 2
export const MAX_DEPTH = 8

const MAX_TREE_ENTRIES = 200

const MAX_LARGEST = 10

const NO_PERMISSION_CODES = ["EACCES", "EPERM"] as const

export type ViewArgs = { path: string; depth?: number }

const pathSchema = z.string().describe("Where it lies, from the desk's root.")

const treeEntrySchema = z.object({
  path: pathSchema,
  kind: itemKindSchema.describe("What lies there."),
  bytes: countSchema.describe("Its size, for a folder that of everything in it."),
  files: countSchema.optional().describe("For a folder, the number of everything in it that is no folder."),
})

/** What `view` gives beside what both methods do. */
export const viewShape = {
  changed: z.string().optional().describe("view: when the draft's newest file changed."),
  tree: z
    .array(treeEntrySchema)
    .optional()
    .describe("view: what the draft holds down to depth, the upper levels and the larger entries first where cut."),
  tree_total: countSchema.optional().describe("view: how many entries there are down to depth."),
  largest: z
    .array(z.object({ path: pathSchema, bytes: countSchema.describe("Its size.") }))
    .optional()
    .describe("view: the largest files of the draft, at any depth."),
  links_cut: z
    .array(z.string())
    .optional()
    .describe("view: links that a move of the draft would break, the first ones by name."),
  links_cut_total: countSchema.optional().describe("view: how many links a move of the draft would break."),
  git_ties: z
    .array(
      z.object({
        path: pathSchema,
        kind: z
          .enum(GIT_TIE_KINDS)
          .describe(
            "linked_worktree: a linked worktree of a repository. has_worktrees: a repository that has one. separate_repository: a folder whose repository lies apart from it.",
          ),
      }),
    )
    .optional()
    .describe("view: folders that git ties to their place, the first ones by name."),
  git_ties_total: countSchema.optional().describe("view: how many folders git ties to their place."),
  instruction_files: z
    .array(z.string())
    .optional()
    .describe("view: the files and folders that harnesses take for instructions or settings, the first ones by name."),
  instruction_files_total: countSchema.optional().describe("view: how many such files and folders there are."),
}

type Compare = (a: Met, b: Met) => number

const bySize: Compare = (a, b) => b.bytes - a.bytes || compareNames(a.path, b.path)

/** Which entries a cut tree keeps: the upper levels, and within a level the larger. */
const byRank: Compare = (a, b) => a.level - b.level || bySize(a, b)

/** A folder is followed by what it holds, names by `compareNames`. */
const byTreePlace: Compare = (a, b) => {
  const [first, second] = [a.path.split("/"), b.path.split("/")]
  const at = first.findIndex((name, index) => name !== second[index])
  if (at < 0) return first.length - second.length
  return at < second.length ? compareNames(first[at]!, second[at]!) : 1
}

function noDraft(path: string): ToolError {
  return new ToolError("not_found", `There is no draft "${path}".`, { details: { reason: "unknown_item" } })
}

function noPermission(path: string): ToolError {
  const details = { reason: "unreadable" }
  return new ToolError("forbidden", `There is no permission to look at "${path}".`, { details })
}

/** The measure of the draft at a path, refused where nothing is there or the system does not let it be looked at. */
async function measureViewed(
  desk: Desk,
  entry: DraftEntry,
  path: string,
  signal: AbortSignal | undefined,
  onMet: (met: Met) => void,
): Promise<Measure> {
  let measured: Measure | undefined
  try {
    const options = { signal, onMet, spellings: itemSpellings(desk.layout, entry.path) }
    measured = await measure(entry.at, walkBudget(READ_LIMITS), options)
  } catch (error) {
    if (NO_PERMISSION_CODES.some((code) => hasSystemCode(error, code))) throw noPermission(path)
    if (!hasSystemCode(error, "ENAMETOOLONG")) throw error
  }
  if (measured === undefined || isSystemFile(entry.name, measured.kind === "file")) throw noDraft(path)
  return measured
}

export async function viewDraft({ path, depth = DEFAULT_DEPTH }: ViewArgs, ctx: ToolContext, initCommand: string) {
  const desk = await openDesk(ctx, initCommand)
  const now = Date.now()
  const entry = await draftAt(desk, path, ctx.signal)
  const tree: Met[] = []
  const largest: Met[] = []
  let treeTotal = 0
  const measured = await measureViewed(desk, entry, path, ctx.signal, (met) => {
    if (met.level <= depth) {
      treeTotal += 1
      keepFirst(tree, met, MAX_TREE_ENTRIES, byRank)
    }
    if (met.kind === "file") keepFirst(largest, met, MAX_LARGEST, bySize)
  })
  const idleAfter = daysThatApply(undefined, ctx.options, "draft_idle_days")
  const { newest, linksCut, gitTies, instructions, unread, ended } = measured
  const fromRoot = (inDraft: string) => pathIn(entry.path, inDraft)
  return {
    root: desk.layout.root,
    ...describeDraft(entry, measured, now, idleAfter),
    changed: isoTime(newest),
    idle_after_days: idleAfter,
    tree: tree.sort(byTreePlace).map(({ path: inDraft, kind, bytes, files }) => ({
      path: fromRoot(inDraft),
      kind,
      bytes,
      ...(kind === "folder" && { files }),
    })),
    tree_total: treeTotal,
    largest: largest.map((met) => ({ path: fromRoot(met.path), bytes: met.bytes })),
    links_cut: linksCut.items.map(fromRoot),
    links_cut_total: linksCut.total,
    git_ties: gitTies.items.map((tie) => ({ path: fromRoot(tie.path), kind: tie.kind })),
    git_ties_total: gitTies.total,
    instruction_files: instructions.items.map(fromRoot),
    instruction_files_total: instructions.total,
    unread: unread.items.map(fromRoot),
    unread_total: unread.total,
    ...(ended && { limit_reached: true as const }),
  }
}
