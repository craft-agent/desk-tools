import { posix } from "node:path"
import { z } from "zod"
import { ToolError } from "../errors"
import { countSchema, itemKindSchema, pathIn, readShape, withinPathBytes } from "../items/fields"
import { itemSpellings } from "../items/places"
import { sumOf } from "../items/rows"
import { walkBudget, type WalkBudget } from "../items/walk"
import { AUDIENCES, reachesWider, type Audience, type AudiencePlace } from "../layout/audience"
import { deskChanged, openDesk, type Desk, type Project } from "../layout/desk"
import { OWNER_FOLDER_MODE } from "../layout/folders"
import { realDisk } from "../moves/disk"
import { staleError } from "../moves/failures"
import { lookAt, type Identity } from "../moves/identity"
import { relocate, replace, type Replaced } from "../moves/move"
import { ANY_TARGET } from "../targets"
import { confirmWrite, defineTool, type ToolContext, type ToolSpec } from "../tool"
import { projectHome, type TrashHome } from "../trash/places"
import { checkMovables, trashTaker } from "../writes/checks"
import {
  destinationOverlaps,
  instructionsAt,
  instructionsError,
  landingAt,
  moveIntoWay,
  overFacts,
  requireRoom,
  type Destination,
  type Landing,
  type Made,
} from "../writes/destination"
import { lookThrough, MAX_ITEMS, requireSafeSize, requireSafeTotal, WRITE_LIMITS, type Looked } from "../writes/look"
import { asMessage, requireApproved, requireReadable } from "../writes/prompt"
import { movableAt, namedAt, type Movable, type Named, type Reach } from "../writes/reach"
import { judgeAll } from "../writes/refusals"
import { runItems } from "../writes/run"
import { keptAt } from "./kept"
import { leftInDrafts, leftSchema } from "./left"
import { DESCRIPTION, describePromotion, type Promoting } from "./promote-prompt"

export { DRAFT_PROMOTE_TRANSLATIONS } from "./promote-prompt"

const WRITE = { id: "desk_draft_promote", class: "administrative" } as const

/** What a grant's `wider_audience` says of an item that names none, so that a grant can rule out that any does. */
const NO_WIDER = "none"

/** What a promotion takes: the names lead from a home to the drafts folder, a draft's own and what lies in it. */
const IN_A_DRAFT: Reach = {
  takes: (named) => named.kind === "draft" && named.names.length > 2,
  ask: "Give the path of something that lies in a draft, not of the draft itself.",
}

const itemSchema = z.strictObject({
  from: z
    .string()
    .describe(
      "What to keep, by its path from the desk's root: a file, a folder or a link that lies in a draft, never the draft itself.",
    ),
  to: z
    .string()
    .describe(
      "The path that it gets, from the desk's root, its own name included: the project, one of its kept folders, and what comes below.",
    ),
  replace: z
    .literal(true)
    .optional()
    .describe("A file lies at `to` by now and goes into the trash, so that this one takes its place."),
  wider_audience: z
    .enum(AUDIENCES)
    .optional()
    .describe(
      "The audience of the project, where that is wider than the one of the place the item comes from; the person was told.",
    ),
  instruction_files: z
    .literal(true)
    .optional()
    .describe("It holds files that harnesses take for instructions where it comes to lie, and the person was told."),
})

const promotedSchema = z.object({
  from: z.string().describe("Where it lay, from the desk's root."),
  path: z.string().describe("Where it lies now, from the desk's root."),
  kind: itemKindSchema.describe("What it is."),
  bytes: countSchema.describe("The size of everything in it."),
  files: countSchema.describe("The number of everything in it that is no folder."),
  replaced: z
    .string()
    .optional()
    .describe("The entry that the file which lay there went to; a restore brings it back."),
  made: z.array(z.string()).optional().describe("The folders on the way that were made."),
  links_cut: z
    .array(z.string())
    .optional()
    .describe("Links that no longer lead where they did, by their new paths, the first ones by name."),
  links_cut_total: countSchema.optional().describe("How many links no longer lead where they did."),
  newer: z
    .string()
    .optional()
    .describe("Where a file lies that another program saved under the old name meanwhile; it was not moved."),
})

const outputSchema = z.object({
  root: readShape.root,
  project: z.string().describe("The project that the items went into, from the desk's root."),
  promoted: z.array(promotedSchema).describe("What was moved, in the order of the call."),
  totals: z
    .object({
      items: countSchema.describe("How many items were moved."),
      files: countSchema.describe("The number of everything in them that is no folder."),
      bytes: countSchema.describe("The size of everything in them."),
    })
    .describe("The sums over what was moved."),
  left_in_drafts: z.array(leftSchema).describe("What stays in each draft that an item came from."),
  errors: z.record(z.string(), z.string()).optional().describe("What was not moved and why, by `from`."),
})

type Asked = z.output<typeof itemSchema>

/** An item of a promotion as far as the spellings, the layout and the caller's settings tell. */
type NamedPromotion = {
  /** `from` as the call gave it. */
  given: string
  source: Named
  project: Project
  destination: Destination
  /** The home of the project, into whose trash a file that gives way goes. */
  toHome: TrashHome
  replace: boolean
  instructionFiles: boolean
  widerFrom: Audience | undefined
}

type Sourced = NamedPromotion & Movable

type Landed = Sourced & { found: Identity; landing: Landing }

type Walked = Landed & Looked & Promoting

/**
 * Refuses an item that reaches a wider audience without naming it, or that
 * names another one than the project's. Gives the old audience where the new
 * one is wider.
 */
function widerFrom(
  { from, wider_audience: named }: Asked,
  place: AudiencePlace,
  { path, id, audience }: Project,
): Audience | undefined {
  const wider = reachesWider(place, { audience, id })
  if (named === undefined ? !wider : named === audience) return wider ? place.audience : undefined
  const lies = `it lies where the audience is ${place.audience}, and that of "${path}" is ${audience}`
  const seen =
    place.audience === audience
      ? `others: where it lies and "${path}" are both ${audience}, each to people of its own`
      : `more: ${lies}`
  const message = wider
    ? `"${from}" would be seen by ${seen}. Tell the person, and say wider_audience: "${audience}".`
    : `"${from}" says wider_audience: "${named}", but ${lies}. Leave wider_audience out.`
  const details = { reason: "wider_audience", audiences: { from: place.audience, to: audience } }
  throw new ToolError("invalid_argument", message, { details })
}

/** Told by path: a folder that is mounted in two areas is listed in each, with an audience there. */
function requireOneProject(items: readonly NamedPromotion[]): void {
  const destinations = [...new Set(items.map(({ project }) => project.path))]
  if (destinations.length === 1) return
  const quoted = destinations.map((path) => `"${path}"`)
  const message = `One call goes into one project, and these go into ${quoted.slice(0, -1).join(", ")} and ${quoted.at(-1)}. Make one call for each.`
  throw new ToolError("invalid_argument", message, { details: { reason: "several_destinations", destinations } })
}

/** What the first stage takes of the layout for each item, which the question was about. */
function readingOf(items: readonly NamedPromotion[]): string {
  return JSON.stringify(items.map(({ project: { id, path, audience }, widerFrom }) => [id, path, audience, widerFrom]))
}

/** What an item is told from another by when it is moved. */
async function identityAt({ at, path }: Movable): Promise<Identity> {
  const found = await lookAt(realDisk, at)
  if (found === undefined) throw staleError(path)
  return found
}

/**
 * The third stage: by a few looks, that no two items or places touch, that each
 * way is the desk's own and its name can be had, and that the volume and the
 * folders allow the move.
 */
async function landAll(items: readonly Sourced[], paths: readonly string[]): Promise<Landed[]> {
  await checkMovables(items, paths)
  const moving = await Promise.all(
    items.map(async (item) => ({
      item,
      source: item.at,
      found: await identityAt(item),
      given: item.given,
      path: item.destination.path,
    })),
  )
  const overlapping = destinationOverlaps(moving)
  return judgeAll(moving, paths, async (one) => {
    const overlap = overlapping.get(one)
    if (overlap) throw overlap
    const { item, found } = one
    const landing = await landingAt(item.destination, { found, replace: item.replace })
    const path = posix.join(item.project.path, ...landing.names)
    if (landing.over) requireSafeSize(Number(landing.over.found.size ?? 0), path)
    const { at: taker } = await trashTaker(item.toHome)
    await requireRoom({ at: item.at, path: item.path, into: landing.folder, also: [taker] })
    return { ...item, found, landing, destination: { ...item.destination, names: landing.names, path } }
  })
}

/** The last stage: the walk through an item, judged for the name it gets and the folder it comes to lie in. */
async function walked(desk: Desk, item: Landed, budget: WalkBudget, signal?: AbortSignal): Promise<Walked> {
  const { names } = item.destination
  const judged = {
    ...item,
    judgedAs: { name: names.at(-1)!, parent: names.at(-2)! },
    spellings: itemSpellings(desk.layout, item.path),
  }
  const looked = await lookThrough(judged, budget, signal)
  const instructions = instructionsAt(item.destination, looked.measured)
  if (instructions.length > 0 && !item.instructionFiles) throw instructionsError(item.given, instructions)
  return { ...judged, ...looked, instructions }
}

/**
 * Moves one item to where it is kept. The folders that are made for it go again
 * where it does not arrive.
 */
async function keep(item: Landed & Looked): Promise<{ made: Made[]; moved: Replaced }> {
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

/** What the result says of an item that was moved. */
function promoted({ path: from, measured, destination: { path } }: Walked, made: Made[], moved: Replaced) {
  const { kind, bytes, files, linksCut } = measured
  const { replaced, newer } = moved
  return {
    from,
    path,
    kind,
    bytes,
    files,
    ...(replaced !== undefined && { replaced }),
    ...(made.length > 0 && { made: made.map((folder) => folder.path) }),
    ...(linksCut.total > 0 && {
      links_cut: withinPathBytes(linksCut.items.map((inItem) => pathIn(path, inItem))),
      links_cut_total: linksCut.total,
    }),
    ...(newer !== undefined && { newer }),
  }
}

/**
 * The tool that moves items out of drafts into a project's kept folders.
 * `initCommand` is the command that makes a layout, as a person types it, which
 * a refusal for the layout names.
 */
export function promoteTool(initCommand: string): ToolSpec {
  /** The first stage: every `from` and `to` by their spelling, the layout and the settings alone. */
  async function named(asked: readonly Asked[], ctx: ToolContext) {
    const desk = await openDesk(ctx, initCommand)
    const paths = asked.map(({ from }) => from)
    const items = await judgeAll(asked, paths, async (item): Promise<NamedPromotion> => {
      const source = await namedAt(desk, item.from, IN_A_DRAFT, ctx.signal)
      const { project, destination } = await keptAt(desk, item.to, ctx.signal)
      return {
        given: item.from,
        source,
        project,
        destination,
        toHome: projectHome(desk, project),
        replace: item.replace === true,
        instructionFiles: item.instruction_files === true,
        widerFrom: widerFrom(item, source.home, project),
      }
    })
    requireOneProject(items)
    return { desk, paths, items }
  }

  /** The second stage: each `from`, gone to name by name. */
  async function sourced(asked: readonly Asked[], ctx: ToolContext) {
    const { desk, paths, items } = await named(asked, ctx)
    const found = await judgeAll(items, paths, async (item) => ({
      ...item,
      ...(await movableAt(desk, item.source, item.given, IN_A_DRAFT)),
    }))
    return { desk, paths, items: found }
  }

  async function reached(asked: readonly Asked[], ctx: ToolContext) {
    const { desk, paths, items } = await sourced(asked, ctx)
    return { desk, paths, items: await landAll(items, paths) }
  }

  /** Every check of a call, and what it shows of the items that passed them. */
  async function checked(asked: readonly Asked[], ctx: ToolContext) {
    const { desk, paths, items } = await reached(asked, ctx)
    const budget = walkBudget(WRITE_LIMITS)
    const looked = await judgeAll(items, paths, (item) => walked(desk, item, budget, ctx.signal))
    requireSafeTotal(looked)
    const description = describePromotion(looked)
    requireReadable(description, looked.length, ctx.options)
    return { desk, items: looked, description }
  }

  return defineTool({
    ...WRITE,
    title: "Keep in a project",
    intent: "About to move items from drafts into a project",
    description: DESCRIPTION,
    toolset: "filing",
    needsDescription: true,
    input: z.strictObject({
      items: z.array(itemSchema).min(1).max(MAX_ITEMS).describe("What to keep, each with the path that it gets."),
    }),
    output: outputSchema,
    bounds: {
      from: { kind: "prefix", separator: "/", description: "the drafts its items may come from, by their paths" },
      to: { kind: "prefix", separator: "/", description: "the folders its items may go to, by their paths" },
      items: { kind: "max", description: "the most items of one call" },
      replace: { kind: "allow", description: "whether a call may replace a file, which then goes into the trash" },
      wider_audience: {
        kind: "oneOf",
        values: [NO_WIDER, ...AUDIENCES],
        description: `the wider audiences that its items may name, and ${NO_WIDER} for one that names none`,
      },
      instruction_files: {
        kind: "allow",
        description: "whether a call may bring files that harnesses take for instructions into a project",
      },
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
      await confirmWrite(WRITE, ctx, asMessage(description))
      // A mark in the layout can have changed while the question was open, and no later step reads it.
      if (readingOf((await named(args.items, ctx)).items) !== readingOf(items)) throw deskChanged()
      const trashesOf = ({ home, toHome }: Walked) => [home.trash, toHome.trash]
      const { done, errors } = await runItems(items, ctx.signal, trashesOf, async (item) => {
        const { made, moved } = await keep(item)
        return promoted(item, made, moved)
      })
      const taken = items.filter((item) => done.some(({ from }) => from === item.path))
      return {
        root: desk.layout.root,
        project: items[0]!.project.path,
        promoted: done,
        totals: { items: done.length, files: sumOf(done, "files"), bytes: sumOf(done, "bytes") },
        left_in_drafts: await leftInDrafts(taken, ctx.signal),
        ...(errors && { errors }),
      }
    },
  })
}
