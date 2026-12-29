import { realpath } from "node:fs/promises"
import { dirname, join } from "node:path"
import { throwIfAborted } from "../abort"
import { cut } from "../describe"
import { withinPathBytes } from "../items/fields"
import { isLink } from "../items/places"
import { MAX_NAMED, READ_LIMITS, walkBudget } from "../items/walk"
import type { AreaProjects, Project } from "../layout/desk"
import { folderAt } from "../layout/folders"
import { readGuide } from "../layout/guide"
import { shownAreas } from "../layout/view"
import { namedProjects } from "./names"
import { compared, repeatedPassages, sharedPassages, type Compared } from "./passages"
import { isOver, missingPaths, type Allowance, type GuideHome, type Reach } from "./paths"
import { proseOf, type Prose } from "./prose"

export const GUIDE_FINDING_KINDS = [
  "missing_path",
  "said_above",
  "said_in_several",
  "restricted_name",
  "too_long",
  "refused",
  "unreadable",
] as const

export type GuideFinding = {
  kind: (typeof GUIDE_FINDING_KINDS)[number]
  line?: number
  text?: string
  with?: string[]
  with_total?: number
}

/** The range of the most characters that a guide may be given. */
export const MIN_GUIDE_CHARS = 500
export const MAX_GUIDE_CHARS = 100_000

/** A character takes up to four bytes, so a longer file is past every limit. */
const MAX_GUIDE_BYTES = 4 * MAX_GUIDE_CHARS
/** The most characters of what a finding quotes. */
const MAX_QUOTED_CHARS = 120
const MAX_REPEATED = 10

/** A place that can have a guide; `at` is its path, `.` for the root. */
type Place = GuideHome & { at: string; dir: string }

/** A guide's text as each check needs it, worked out once. */
type Content = { prose: Prose; chars: number; compared: Compared }

/** The guide of a place as it was read; `linked` where the place holds a link to the file. */
type Held = {
  place: Place
  path: string
  linked: boolean
  reading: Awaited<ReturnType<typeof readGuide>>
  content?: Content
}

/** A guide whose text was read, so that others can be compared with it. */
type ReadGuide = Held & { content: Content }

/** The findings of one place, all of them counted. */
export type PlaceGuide = { guide_findings: GuideFinding[]; guide_findings_total: number }

type GuideEntry = { path: string; chars: number; same_as?: string }

type GuideChecks = {
  guides: GuideEntry[]
  /** By the place's path, `.` for the root; only the places that have findings. */
  found: Map<string, PlaceGuide>
  /** The places whose guide the time for looks did not reach, or not to its end. */
  unfinished: Set<string>
}

export type Selected = Pick<AreaProjects, "area" | "projects">

/** `whole` says that the call is about the whole desk; else the guides above a project are read and not reported. */
type Asked = { limit: number | null; whole: boolean; signal: AbortSignal | undefined }

type Call = {
  reach: Reach
  asked: Asked
  allowance: Allowance
  /** By file, the guide whose place tells what is found in it. */
  tellers: Map<string, Held>
  /** By file, the place that its paths are read from. */
  homes: Map<string, GuideHome>
  /** By file, the restricted projects that it is not to name. */
  unnamed: Map<string, readonly Project[]>
  checks: GuideChecks
}

async function holdGuide({ reach, allowance, checks, asked }: Call, place: Place): Promise<Held | undefined> {
  throwIfAborted(asked.signal)
  if (isOver(allowance)) {
    checks.unfinished.add(place.at)
    return undefined
  }
  const { guide } = reach.desk.layout
  const reading = await readGuide(reach.desk, place.dir, MAX_GUIDE_BYTES, asked.signal)
  if (reading.state === "none") return undefined
  const linked = await isLink(join(place.dir, guide))
  const held = { place, path: [...place.parts, guide].join("/"), linked, reading }
  if (reading.state !== "there") return held
  const prose = proseOf(reading.text)
  return { ...held, content: { prose, chars: [...reading.text].length, compared: compared(prose.text) } }
}

/** The `folderId` of the folder that the file of a guide lies in. */
async function folderHolding(reach: Reach, { place }: Held): Promise<string | undefined> {
  const file = await realpath(join(place.dir, reach.desk.layout.guide)).catch(() => undefined)
  return file === undefined ? undefined : folderAt(dirname(file))
}

/** The root, and the areas and projects in view, by the `folderId` of their folders. */
async function placesInView({ desk, listed }: Reach): Promise<Map<string | undefined, GuideHome>> {
  const places = new Map<string | undefined, GuideHome>([[await folderAt(desk.layout.root), { parts: [] }]])
  for (const { area, projects } of shownAreas(desk, listed)) {
    places.set(area.id, { parts: [area.name] })
    for (const project of projects) places.set(project.id, { parts: [area.name, project.name], project })
  }
  return places
}

/**
 * Settles, for each file, which of the places that hold it as their guide tells
 * its findings: the one where the file itself lies, else the first. Its paths
 * are read from the place in view where it lies, also one that the call reads
 * no guide of. A file that others than a restricted project's own callers get
 * is not to name one, but for the project it lies in, which whoever is handed
 * it may see.
 */
async function settle(call: Call, held: readonly Held[]): Promise<void> {
  const sharers = new Map<string, Held[]>()
  for (const guide of held) {
    const { id } = guide.reading
    if (id !== undefined) sharers.set(id, [...(sharers.get(id) ?? []), guide])
  }
  const restricted = call.reach.listed
    .flatMap(({ projects }) => projects)
    .filter(({ audience }) => audience === "restricted")
  const inView = await placesInView(call.reach)
  for (const [id, guides] of sharers) {
    const teller = guides.find((guide) => !guide.linked) ?? guides[0]!
    const holding = await folderHolding(call.reach, teller)
    const lies = holding === undefined ? undefined : inView.get(holding)
    call.tellers.set(id, teller)
    call.homes.set(id, lies ?? teller.place)
    const ownAlone = guides.every(({ place }) => place.project?.audience === "restricted")
    if (ownAlone && (lies?.project === undefined || lies.project.audience === "restricted")) continue
    call.unnamed.set(
      id,
      restricted.filter((project) => project.id !== holding),
    )
  }
}

function wasRead(held: Held | undefined): held is ReadGuide {
  return held?.content !== undefined
}

/** Guides as `passages` compares them: each by its path. */
function toCompare(guides: readonly ReadGuide[]): { path: string; text: Compared }[] {
  return guides.map(({ path, content }) => ({ path, text: content.compared }))
}

async function findingsOf(call: Call, held: Held, above: readonly (Held | undefined)[]): Promise<GuideFinding[]> {
  const { place, reading } = held
  if (reading.state === "none") return []
  if (reading.state !== "there") return [{ kind: reading.state }]
  const { reach, allowance, asked } = call
  const { prose, chars, compared: text } = held.content!
  const paths = await missingPaths(reach, call.homes.get(reading.id!)!, prose, allowance, asked.signal)
  if (allowance.reached) call.checks.unfinished.add(place.at)
  // No text is compared with itself, which one file standing above itself would be.
  const higher = above.filter(wasRead).filter((upper) => upper.place.parts.length < place.parts.length)
  const others = higher.filter((upper) => upper.reading.id !== reading.id)
  const shared = sharedPassages(text, toCompare(others))
  const named = namedProjects(reading.text, call.unnamed.get(reading.id!) ?? [])
  return [
    ...(asked.limit !== null && chars > asked.limit ? [{ kind: "too_long" as const }] : []),
    ...paths.map((found) => ({ kind: "missing_path" as const, ...found })),
    ...shared.map((found) => ({ kind: "said_above" as const, ...found })),
    ...named.map((found) => ({ kind: "restricted_name" as const, ...found })),
  ]
}

/** The guide whose place tells the findings of this one's file. */
function tellerOf({ tellers }: Call, held: Held): Held {
  return held.reading.id === undefined ? held : tellers.get(held.reading.id)!
}

/** One guide for each file among these: the one that tells its findings where that is one of them. */
function onePerFile(call: Call, guides: readonly ReadGuide[]): ReadGuide[] {
  const taken = new Set<string | undefined>()
  return guides.filter((guide) => {
    const teller = tellerOf(call, guide)
    if (teller !== guide && (guides.includes(teller as ReadGuide) || taken.has(guide.reading.id))) return false
    taken.add(guide.reading.id)
    return true
  })
}

/**
 * Takes a place's guide into the checks: the findings without a line first,
 * then by line. `more` are findings of the place itself, and `uncounted` those
 * of them that were found and are not among these.
 */
async function addPlace(
  call: Call,
  place: string,
  held: Held | undefined,
  above: readonly (Held | undefined)[],
  more: readonly GuideFinding[] = [],
  uncounted = 0,
): Promise<void> {
  const teller = held === undefined ? undefined : tellerOf(call, held)
  if (wasRead(held)) {
    const same = teller === held ? undefined : teller!.path
    const { chars } = held.content
    call.checks.guides.push({ path: held.path, chars, ...(same !== undefined && { same_as: same }) })
  }
  // With project the guides above are not reported, so what is found in a file of theirs is told where the project has it.
  const toldHere = teller === held || (!call.asked.whole && teller?.place.project === undefined)
  const own = toldHere && teller !== undefined ? await findingsOf(call, teller, above) : []
  const findings = [...own, ...more]
  if (findings.length === 0) return
  const ordered = findings.sort((a, b) => (a.line ?? 0) - (b.line ?? 0))
  call.checks.found.set(place, {
    guide_findings: ordered.slice(0, MAX_NAMED).map(({ text, with: holding, ...finding }) => ({
      ...finding,
      ...(text !== undefined && { text: cut(text, MAX_QUOTED_CHARS) }),
      ...(holding !== undefined && {
        with: withinPathBytes(holding.slice(0, MAX_NAMED)),
        with_total: holding.length,
      }),
    })),
    guide_findings_total: findings.length + uncounted,
  })
}

/** The passages that the guides of an area's projects have in common, as findings of the area. */
function severalFindings(projects: readonly ReadGuide[], above: readonly ReadGuide[]) {
  const passages = repeatedPassages(
    toCompare(projects),
    above.map(({ content }) => content.compared),
  )
  const findings = passages.map((found) => ({ kind: "said_in_several" as const, ...found }))
  return { shown: findings.slice(0, MAX_REPEATED), total: findings.length }
}

/** What is to be put right in the guides of the root, of these areas and of their projects. */
export async function checkGuides(reach: Reach, selected: readonly Selected[], asked: Asked) {
  const checks: GuideChecks = { guides: [], found: new Map(), unfinished: new Set() }
  const allowance: Allowance = { budget: walkBudget(READ_LIMITS), reached: false }
  const call: Call = { reach, asked, allowance, tellers: new Map(), homes: new Map(), unnamed: new Map(), checks }

  // Every guide is read before any is judged, since one file can be the guide of several places.
  const root = await holdGuide(call, { at: ".", parts: [], dir: reach.desk.layout.root })
  const areas = []
  for (const { area, projects } of selected) {
    const own = await holdGuide(call, { at: area.name, parts: [area.name], dir: area.path })
    const below: (Held | undefined)[] = []
    for (const project of projects) {
      const place = { at: project.path, parts: [area.name, project.name], dir: project.dir, project }
      below.push(await holdGuide(call, place))
    }
    areas.push({ name: area.name, own, below })
  }
  const held = [root, ...areas.flatMap(({ own, below }) => [own, ...below])]
  await settle(
    call,
    held.filter((guide) => guide !== undefined),
  )

  if (asked.whole) await addPlace(call, ".", root, [])
  for (const { name, own, below } of areas) {
    const above = [own, root]
    if (asked.whole) {
      const { shown, total } = severalFindings(onePerFile(call, below.filter(wasRead)), above.filter(wasRead))
      await addPlace(call, name, own, [root], shown, total - shown.length)
    }
    for (const project of below) {
      if (project !== undefined) await addPlace(call, project.place.at, project, above)
    }
  }
  // A place whose file another place tells is no further checked than that one.
  for (const guide of held) {
    if (guide !== undefined && checks.unfinished.has(tellerOf(call, guide).place.at)) {
      checks.unfinished.add(guide.place.at)
    }
  }
  return { ...checks, limit_reached: allowance.reached }
}
