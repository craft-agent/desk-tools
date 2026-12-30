import { z } from "zod"
import { sumOf } from "../items/rows"
import { AUDIENCES } from "../layout/audience"
import { deskChanged } from "../layout/desk"
import { OWNER_FOLDER_MODE } from "../layout/folders"
import { realDisk } from "../moves/disk"
import { relocate, replace, type Replaced } from "../moves/move"
import { ANY_TARGET } from "../targets"
import { confirmWrite, defineTool, type ToolSpec } from "../tool"
import { moveIntoWay, overFacts, type Made } from "../writes/destination"
import { MAX_ITEMS, type Looked } from "../writes/look"
import { asMessage, requireApproved } from "../writes/prompt"
import type { Movable } from "../writes/reach"
import { runItems } from "../writes/run"
import { itemSchema, movedItem, type ItemWords, type totalsSchema } from "./fields"
import { intoOf } from "./place"
import { readingOf, stagesOf, type Filing, type Landed, type Walked } from "./stages"

/** What a grant's `wider_audience` says of an item that names none, so that a grant can rule out that any does. */
const NO_WIDER = "none"

/** What a filing call did, for its result. */
type Done<S extends Movable> = {
  /** The desk's root. */
  root: string
  /** The one place that the items went into, from the desk's root. */
  into: string
  moved: ReturnType<typeof movedItem>[]
  totals: z.infer<typeof totalsSchema>
  /** The items that moved, as the checks found them. */
  taken: readonly Walked<S>[]
  signal: AbortSignal | undefined
}

/** What one filing tool is told from another by. */
export type FilingToolSpec<S extends Movable, O extends z.ZodObject<any>> = {
  id: string
  title: string
  intent: string
  description: string
  words: ItemWords & { items: string }
  /** The descriptions of the bounds that are in the tool's own words. */
  bounds: { from: string; to: string; instruction_files: string }
  filing: Filing<S>
  output: O
  /** What follows the moves: the result under the tool's own names, its `errors` left out. */
  result: (done: Done<S>) => Promise<z.input<O>>
}

/**
 * Moves one item to where it goes. The folders that are made for it go again
 * where it does not arrive.
 */
async function moveItem<S extends Movable>(item: Landed<S> & Looked): Promise<{ made: Made[]; moved: Replaced }> {
  const { at, found, home, from, measured, toHome, destination, landing } = item
  const mode = toHome.trash.closed ? OWNER_FOLDER_MODE : undefined
  return moveIntoWay(destination, mode, async () => {
    const source = { at, found }
    const facts = { from, bytes: measured.bytes, files: measured.files }
    const { over } = landing
    if (over === undefined) return relocate(realDisk, source, landing.at, home.trash, facts, toHome.trash)
    const both = { item: facts, over: await overFacts(landing, over) }
    return replace(realDisk, source, over, home.trash, toHome.trash, both)
  })
}

/**
 * A tool that moves items from where they lie to a path that each is given.
 * `initCommand` is the command that makes a layout, as a person types it, which
 * a refusal for the layout names.
 */
export function filingTool<S extends Movable, O extends z.ZodObject<any>>(
  spec: FilingToolSpec<S, O>,
  initCommand: string,
): ToolSpec {
  const write = { id: spec.id, class: "administrative" } as const
  const { named, sourced, reached, checked } = stagesOf(spec.filing, initCommand)
  const { items: itemsWords, ...words } = spec.words
  return defineTool({
    ...write,
    title: spec.title,
    intent: spec.intent,
    description: spec.description,
    toolset: "filing",
    needsDescription: true,
    input: z.strictObject({
      items: z.array(itemSchema(words)).min(1).max(MAX_ITEMS).describe(itemsWords),
    }),
    output: spec.output,
    bounds: {
      from: { kind: "prefix", separator: "/", description: spec.bounds.from },
      to: { kind: "prefix", separator: "/", description: spec.bounds.to },
      items: { kind: "max", description: "the most items of one call" },
      replace: { kind: "allow", description: "whether a call may replace a file, which then goes into the trash" },
      wider_audience: {
        kind: "oneOf",
        values: [NO_WIDER, ...AUDIENCES],
        description: `the wider audiences that its items may name, and ${NO_WIDER} for one that names none`,
      },
      instruction_files: { kind: "allow", description: spec.bounds.instruction_files },
    },
    async measure(args, ctx) {
      const { items } = await sourced(args.items, ctx)
      return {
        from: items.map(({ path }) => path),
        to: items.map(({ destination }) => destination.path),
        items: items.length,
        replace: items.some(({ replace }) => replace),
        wider_audience: [...new Set(args.items.map(({ wider_audience }) => wider_audience ?? NO_WIDER))],
        instruction_files: items.some(({ instructionFiles }) => instructionFiles),
      }
    },
    targets: () => [ANY_TARGET],
    async gate(args, ctx) {
      await reached(args.items, ctx)
    },
    async describe(args, ctx) {
      return (await checked(args.items, ctx)).description
    },
    async execute(args, ctx) {
      const { desk, items, description } = await checked(args.items, ctx)
      requireApproved(ctx.described, description)
      await confirmWrite(write, ctx, asMessage(description))
      // A mark in the layout can have changed while the question was open, and no later step reads it.
      if (readingOf((await named(args.items, ctx)).items) !== readingOf(items)) throw deskChanged()
      const trashesOf = ({ home, toHome }: Walked<S>) => [home.trash, toHome.trash]
      const { done, errors } = await runItems(items, ctx.signal, trashesOf, async (item) => {
        const { made, moved } = await moveItem(item)
        return movedItem(item, made, moved)
      })
      const taken = items.filter((item) => done.some(({ from }) => from === item.path))
      const result = await spec.result({
        root: desk.layout.root,
        into: intoOf(items[0]!),
        moved: done,
        totals: { items: done.length, files: sumOf(done, "files"), bytes: sumOf(done, "bytes") },
        taken,
        signal: ctx.signal,
      })
      return { ...result, ...(errors && { errors }) }
    },
  })
}
