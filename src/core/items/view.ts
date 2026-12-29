import { z } from "zod"
import { ToolError } from "../errors"
import { hasSystemCode } from "../grant/store"
import { isDenied } from "../layout/folders"
import type { Layout } from "../layout/load"
import { compareNames } from "../layout/names"
import { countSchema, itemKindSchema, MAX_TREE_PATH_BYTES, pathIn, withinPathBytes } from "./fields"
import { GIT_TIE_KINDS } from "./git-ties"
import { itemSpellings, noPermission, type ItemNoun, type ItemPlace } from "./places"
import { isSystemFile, keepFirst, measure, READ_LIMITS, walkBudget, type Measure, type Met } from "./walk"

/** How deep a tree is shown unless asked, and the most when asked, as docs/conventions.md gives them. */
const DEFAULT_DEPTH = 2
const MAX_DEPTH = 8

const MAX_TREE_ENTRIES = 200

const MAX_LARGEST = 10

/** The latest and earliest times a Date can hold, in milliseconds from 1970. */
const MAX_DATE_MS = 8.64e15

const MINUTE_MS = 60 * 1000

export const depthArg = z
  .number()
  .int()
  .min(1)
  .max(MAX_DEPTH)
  .optional()
  .describe(`view: how many levels of the tree to show, ${DEFAULT_DEPTH} unless given.`)

/**
 * A time of a file as ISO text by the machine's own clock, so that its day is
 * the one a person sees there. One beyond what a Date holds is given as the
 * nearest that it does, by UTC where that has no time of the machine's.
 */
export function isoTime(time: number): string {
  const date = new Date(Math.min(Math.max(time, -MAX_DATE_MS), MAX_DATE_MS))
  const ahead = -Math.round(date.getTimezoneOffset())
  const local = new Date(date.getTime() + ahead * MINUTE_MS)
  if (Number.isNaN(local.getTime())) return date.toISOString()
  const twoDigits = (part: number) => String(Math.trunc(part)).padStart(2, "0")
  const offset = `${ahead < 0 ? "-" : "+"}${twoDigits(Math.abs(ahead) / 60)}:${twoDigits(Math.abs(ahead) % 60)}`
  return local.toISOString().replace("Z", offset)
}

const pathSchema = z.string().describe("Where it lies, from the desk's root.")

const treeEntrySchema = z.object({
  path: pathSchema,
  kind: itemKindSchema.describe("What lies there."),
  bytes: countSchema.describe("Its size, for a folder that of everything in it."),
  files: countSchema.optional().describe("For a folder, the number of everything in it that is no folder."),
})

/** What `view` gives of any item beside what both methods of its tool do. */
export function viewShape(noun: ItemNoun) {
  return {
    changed: z
      .string()
      .optional()
      .describe(`view: when the ${noun}'s newest file changed, by the machine's own clock.`),
    tree: z
      .array(treeEntrySchema)
      .optional()
      .describe(`view: what the ${noun} holds down to depth, the upper levels and the larger entries first where cut.`),
    tree_total: countSchema.optional().describe("view: how many entries there are down to depth."),
    largest: z
      .array(z.object({ path: pathSchema, bytes: countSchema.describe("Its size.") }))
      .optional()
      .describe(`view: the largest files of the ${noun}, at any depth.`),
    links_cut: z
      .array(z.string())
      .optional()
      .describe(`view: links that a move of the ${noun} would break, the first ones by name.`),
    links_cut_total: countSchema.optional().describe(`view: how many links a move of the ${noun} would break.`),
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
      .describe(
        "view: the files and folders that harnesses take for instructions or settings, the first ones by name.",
      ),
    instruction_files_total: countSchema.optional().describe("view: how many such files and folders there are."),
  }
}

type Compare = (a: Met, b: Met) => number

const bySize: Compare = (a, b) => b.bytes - a.bytes || compareNames(a.path, b.path)

/** Which entries a cut tree keeps: the upper levels, and within a level the larger. */
const byRank: Compare = (a, b) => a.level - b.level || bySize(a, b)

/** A folder is followed by what it holds, names by `compareNames`. */
function byTreePlace(a: { path: string }, b: { path: string }): number {
  const [first, second] = [a.path.split("/"), b.path.split("/")]
  const at = first.findIndex((name, index) => name !== second[index])
  if (at < 0) return first.length - second.length
  return at < second.length ? compareNames(first[at]!, second[at]!) : 1
}

function noItem(noun: ItemNoun, path: string): ToolError {
  return new ToolError("not_found", `There is no ${noun} "${path}".`, { details: { reason: "unknown_item" } })
}

/** A call of `view`: the item by the path it was asked by, and the levels of the tree. */
export type ViewRequest = { path: string; depth?: number }

type ViewContext = { layout: Layout; signal: AbortSignal | undefined }

/** The measure of an item, refused where nothing is there or the system does not let it be looked at. */
async function measureViewed(
  noun: ItemNoun,
  { at, name, path: own }: ItemPlace,
  path: string,
  { layout, signal }: ViewContext,
  onMet: (met: Met) => void,
): Promise<Measure> {
  let measured: Measure | undefined
  try {
    const options = { signal, onMet, spellings: itemSpellings(layout, own) }
    measured = await measure(at, walkBudget(READ_LIMITS), options)
  } catch (error) {
    if (isDenied(error)) throw noPermission(path)
    if (!hasSystemCode(error, "ENAMETOOLONG")) throw error
  }
  if (measured === undefined || isSystemFile(name, measured.kind === "file")) throw noItem(noun, path)
  return measured
}

/** Looks inside an item: its measure, and the fields that `view` gives of it. */
export async function viewItem(
  noun: ItemNoun,
  item: ItemPlace,
  { path, depth = DEFAULT_DEPTH }: ViewRequest,
  context: ViewContext,
) {
  const tree: Met[] = []
  const largest: Met[] = []
  let treeTotal = 0
  const measured = await measureViewed(noun, item, path, context, (met) => {
    if (met.level <= depth) {
      treeTotal += 1
      keepFirst(tree, met, MAX_TREE_ENTRIES, byRank)
    }
    if (met.kind === "file") keepFirst(largest, met, MAX_LARGEST, bySize)
  })
  const { newest, linksCut, gitTies, instructions, unread, ended } = measured
  const fromRoot = (inItem: string) => pathIn(item.path, inItem)
  const paths = (named: readonly string[]) => withinPathBytes(named.map(fromRoot))
  const ranked = tree.map(({ path: inItem, kind, bytes, files }) => ({
    path: fromRoot(inItem),
    kind,
    bytes,
    ...(kind === "folder" && { files }),
  }))
  const fields = {
    changed: isoTime(newest),
    tree: withinPathBytes(ranked, MAX_TREE_PATH_BYTES).sort(byTreePlace),
    tree_total: treeTotal,
    largest: withinPathBytes(largest.map((met) => ({ path: fromRoot(met.path), bytes: met.bytes }))),
    links_cut: paths(linksCut.items),
    links_cut_total: linksCut.total,
    git_ties: withinPathBytes(gitTies.items.map((tie) => ({ path: fromRoot(tie.path), kind: tie.kind }))),
    git_ties_total: gitTies.total,
    instruction_files: paths(instructions.items),
    instruction_files_total: instructions.total,
    unread: paths(unread.items),
    unread_total: unread.total,
    ...(ended && { limit_reached: true as const }),
  }
  return { measured, fields }
}
