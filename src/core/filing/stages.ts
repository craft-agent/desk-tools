import { posix } from "node:path"
import { ToolError } from "../errors"
import { itemSpellings } from "../items/places"
import { walkBudget, type WalkBudget } from "../items/walk"
import { reachesWider, type Audience, type AudiencePlace } from "../layout/audience"
import { openDesk, type Desk } from "../layout/desk"
import { realDisk } from "../moves/disk"
import { staleError } from "../moves/failures"
import { lookAt, type Identity } from "../moves/identity"
import type { ToolContext } from "../tool"
import type { TrashHome } from "../trash/places"
import { checkMovables, trashTaker } from "../writes/checks"
import {
  destinationOverlaps,
  instructionsAt,
  instructionsError,
  landingAt,
  requireRoom,
  type Landing,
} from "../writes/destination"
import { lookThrough, requireSafeSize, requireSafeTotal, WRITE_LIMITS, type Looked } from "../writes/look"
import { requireReadable } from "../writes/prompt"
import type { Movable } from "../writes/reach"
import { judgeAll } from "../writes/refusals"
import type { Asked } from "./fields"
import { intoOf, type Place } from "./place"
import { describeFiling } from "./prompt"

/** What a `from` names as far as its spelling tells: the home that it lies in, and the look that finds it there. */
export type Taking<S extends Movable> = { home: TrashHome; find: () => Promise<S> }

/** What the stages of one filing tool are told from those of another by. */
export type Filing<S extends Movable> = {
  /** Reads a `from` by its spelling, the layout and the caller's settings alone. */
  takeAt: (desk: Desk, path: string, signal?: AbortSignal) => Promise<Taking<S>>
  /** Reads a `to` by the same. */
  placeAt: (desk: Desk, path: string, signal?: AbortSignal) => Promise<Place>
  /** How the refusal of a call that goes to several places starts. */
  oneDestination: string
}

/** An item of a call as far as the spellings, the layout and the caller's settings tell. */
type Spelled<S extends Movable> = Place & {
  /** `from` as the call gave it. */
  given: string
  source: Taking<S>
  replace: boolean
  instructionFiles: boolean
  widerFrom: Audience | undefined
}

type Sourced<S extends Movable> = Spelled<S> & S

export type Landed<S extends Movable> = Sourced<S> & { found: Identity; landing: Landing }

/** An item with all that the checks found of it. */
export type Walked<S extends Movable> = Landed<S> & Looked & { instructions: string[] }

/**
 * Refuses an item that reaches a wider audience without naming it, or that
 * names another one than that of where it goes. Gives the old audience where
 * the new one is wider.
 */
function widerFrom({ from, wider_audience: named }: Asked, source: AudiencePlace, place: Place): Audience | undefined {
  const { audience } = place.toHome
  const wider = reachesWider(source, place.toHome)
  if (named === undefined ? !wider : named === audience) return wider ? source.audience : undefined
  const into = intoOf(place)
  const lies = `it lies where the audience is ${source.audience}, and that of "${into}" is ${audience}`
  const seen =
    source.audience === audience
      ? `others: where it lies and "${into}" are both ${audience}, each to people of its own`
      : `more: ${lies}`
  const message = wider
    ? `"${from}" would be seen by ${seen}. Tell the person, and say wider_audience: "${audience}".`
    : `"${from}" says wider_audience: "${named}", but ${lies}. Leave wider_audience out.`
  const details = { reason: "wider_audience", audiences: { from: source.audience, to: audience } }
  throw new ToolError("invalid_argument", message, { details })
}

/** Told by path: a folder that is mounted in two areas is listed in each, with an audience there. */
function requireOneDestination(items: readonly Place[], oneDestination: string, keyOf: (item: Place) => string): void {
  const destinations = [...new Map(items.map((item) => [keyOf(item), intoOf(item)])).values()]
  if (destinations.length === 1) return
  const quoted = destinations.map((path) => `"${path}"`)
  const message = `${oneDestination}, and these go into ${quoted.slice(0, -1).join(", ")} and ${quoted.at(-1)}. Make one call for each.`
  throw new ToolError("invalid_argument", message, { details: { reason: "several_destinations", destinations } })
}

/** What the first stage takes of the layout for each item, which the question was about. */
export function readingOf(items: readonly (Place & { widerFrom: Audience | undefined })[]): string {
  return JSON.stringify(
    items.map(({ intoKey, toHome: { id, audience }, widerFrom }) => [id, intoKey, audience, widerFrom]),
  )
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
async function landAll<S extends Movable>(
  items: readonly Sourced<S>[],
  paths: readonly string[],
): Promise<Landed<S>[]> {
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
    const above = item.destination.path.split("/").slice(0, -item.destination.names.length)
    const path = posix.join(...above, ...landing.names)
    if (landing.over) requireSafeSize(Number(landing.over.found.size ?? 0), path)
    const { at: taker } = await trashTaker(item.toHome)
    await requireRoom({ at: item.at, path: item.path, into: landing.folder, also: [taker] })
    return { ...item, found, landing, destination: { ...item.destination, names: landing.names, path } }
  })
}

/** The last stage: the walk through an item, judged for the name it gets and the folder it comes to lie in. */
async function walked<S extends Movable>(
  desk: Desk,
  item: Landed<S>,
  budget: WalkBudget,
  signal?: AbortSignal,
): Promise<Walked<S>> {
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
 * The stages of the checks of a filing call: each looks further than the one
 * before it, and judges every item before it refuses.
 */
export function stagesOf<S extends Movable>({ takeAt, placeAt, oneDestination }: Filing<S>, initCommand: string) {
  /** The first stage: every `from` and `to` by their spelling, the layout and the settings alone. */
  async function named(asked: readonly Asked[], ctx: ToolContext) {
    const desk = await openDesk(ctx, initCommand)
    const paths = asked.map(({ from }) => from)
    const items = await judgeAll(asked, paths, async (item): Promise<Spelled<S>> => {
      const source = await takeAt(desk, item.from, ctx.signal)
      const place = await placeAt(desk, item.to, ctx.signal)
      return {
        ...place,
        given: item.from,
        source,
        replace: item.replace === true,
        instructionFiles: item.instruction_files === true,
        widerFrom: widerFrom(item, source.home, place),
      }
    })
    requireOneDestination(items, oneDestination, ({ intoKey }) => intoKey)
    return { desk, paths, items }
  }

  /** The second stage: each `from`, gone to name by name. */
  async function sourced(asked: readonly Asked[], ctx: ToolContext) {
    const { desk, paths, items } = await named(asked, ctx)
    const found = await judgeAll(items, paths, async (item): Promise<Sourced<S>> => ({
      ...item,
      ...(await item.source.find()),
    }))
    return { desk, paths, items: found }
  }

  async function reached(asked: readonly Asked[], ctx: ToolContext) {
    const { desk, paths, items } = await sourced(asked, ctx)
    const landed = await landAll(items, paths)
    // As the disk spells them now: two spellings can be two places after all.
    requireOneDestination(landed, oneDestination, intoOf)
    return { desk, paths, items: landed }
  }

  /** Every check of a call, and what it shows of the items that passed them. */
  async function checked(asked: readonly Asked[], ctx: ToolContext) {
    const { desk, paths, items } = await reached(asked, ctx)
    const budget = walkBudget(WRITE_LIMITS)
    const looked = await judgeAll(items, paths, (item) => walked(desk, item, budget, ctx.signal))
    requireSafeTotal(looked)
    const description = describeFiling(looked)
    requireReadable(description, looked.length, ctx.options)
    return { desk, items: looked, description }
  }

  return { named, sourced, reached, checked }
}
