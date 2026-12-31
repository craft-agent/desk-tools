import { join } from "node:path"
import { throwIfAborted } from "../abort"
import { isGone } from "../layout/folders"
import { compareNames, nameKey } from "../layout/names"
import { whyOf } from "../moves/failures"
import { lookAt } from "../moves/identity"
import { makeLink, makeLinkFolder, removeLink } from "./change"
import { judgeEntry, type CloneLink, type Entry, type LinkFolder, type Persons } from "./entries"
import { isAsideName } from "./names"
import type { Wanted, WantedLink } from "./wanted"

/** A link by its name, the repository it is of and the clone it leads to. */
export type MadeLink = { name: string; repository: string; clone: string }

/** What a run did in the folder of one project, or would do. `led_to` is what a link said before. */
export type FolderOutcome = {
  made: MadeLink[]
  replaced: (MadeLink & { led_to: string })[]
  taken_away: { name: string; led_to: string }[]
  /** Links that are wanted and whose names the person's entries have, with what each entry is. */
  taken: ({ name: string; repository: string } & Omit<Persons, "is">)[]
  /** Links that are there although other projects, which fewer may see, have their repositories. */
  elsewhere: { name: string; repository: string; projects: string[] }[]
  unnamed: string[]
  /** `name` is absent where the folder itself failed. */
  failed: { name?: string; why: string }[]
  no_folder?: true
}

export type FolderRun = {
  outcome: FolderOutcome
  /** How many of the wanted links were right as they were. */
  right: number
}

export type FolderOptions = {
  /** Change nothing and give what would be done. */
  check: boolean
  /** The search stopped at its limit, so that no link goes for not being wanted. */
  incomplete: boolean
  /** A folder for clones was not looked into or the search stopped, so that no link gets another name. */
  unseen: boolean
  signal?: AbortSignal
}

type Held = { name: string; link: CloneLink }

/** What is to be done in the folder. */
type Plan = { make: WantedLink[]; replace: (Held & { wanted: WantedLink })[]; remove: Held[]; asides: string[] }

const isRight = (entry: Entry | undefined, { clones }: WantedLink) =>
  entry?.is === "clone" && clones.includes(entry.clone)

const mustStay = (link: CloneLink) => link.is === "dead" && link.stays

function tellTaken({ outcome }: FolderRun, { name, repository }: WantedLink, { is, ...entry }: Persons): void {
  outcome.taken.push({ name, repository, ...entry })
}

/** Tells of a wanted link that is there, by the name that it has, where others have its repository. */
function tellThere({ outcome }: FolderRun, { name, repository, elsewhere }: WantedLink, as = name): void {
  if (elsewhere) outcome.elsewhere.push({ name: as, repository, projects: [...elsewhere] })
}

/** The entry that holds a name, as the volume compares names: the one spelled so, else the one a look at it gives. */
async function holderOf(
  { disk, dir }: LinkFolder,
  name: string,
  names: readonly string[],
): Promise<string | undefined> {
  if (names.includes(name)) return name
  const alike = names.filter((other) => nameKey(other) === nameKey(name))
  if (alike.length === 0) return undefined
  const there = await lookAt(disk, join(dir, name))
  for (const other of alike) {
    if (there && (await lookAt(disk, join(dir, other)))?.id === there.id) return other
  }
  return undefined
}

/** What the folder holds, by name; empty where there is no folder. */
async function namesIn({ disk, dir }: LinkFolder): Promise<string[]> {
  try {
    return (await disk.readdir(dir)).sort(compareNames)
  } catch (error) {
    if (isGone(error)) return []
    throw error
  }
}

/** The entries that lead to a clone of a wanted link's repository under any name that it can get. */
function keptFor(link: WantedLink, entries: ReadonlyMap<string, Entry>): string[] {
  const keys = new Set(link.names.map(nameKey))
  return [...entries].flatMap(([name, entry]) => (keys.has(nameKey(name)) && isRight(entry, link) ? [name] : []))
}

async function planned(
  folder: LinkFolder,
  wanted: Wanted,
  run: FolderRun,
  { incomplete, unseen }: FolderOptions,
): Promise<Plan> {
  const all = await namesIn(folder)
  const names = all.filter((name) => !isAsideName(name))
  const entries = new Map<string, Entry>()
  for (const name of names) {
    const entry = await judgeEntry(folder, name)
    if (entry !== undefined) entries.set(name, entry)
  }
  const plan: Plan = { make: [], replace: [], remove: [], asides: all.filter(isAsideName) }
  const kept = new Map(wanted.links.map((link) => [link, unseen ? keptFor(link, entries) : []]))
  const claimed = new Set([...kept.values()].flat())
  run.right += claimed.size
  for (const link of wanted.links) {
    const own = kept.get(link)!
    for (const name of own) tellThere(run, link, name)
    if (own.length > 0) continue
    const holder = await holderOf(folder, link.name, names)
    // A link that stays for another repository has the name.
    if (holder !== undefined && claimed.has(holder)) continue
    const entry = holder === undefined ? undefined : entries.get(holder)
    if (holder !== undefined) claimed.add(holder)
    if (entry === undefined) plan.make.push(link)
    else if (entry.is === "persons") tellTaken(run, link, entry)
    else if (isRight(entry, link)) {
      run.right += 1
      tellThere(run, link)
    } else if (!mustStay(entry)) plan.replace.push({ name: holder!, link: entry, wanted: link })
  }
  for (const [name, entry] of entries) {
    if (claimed.has(name) || incomplete) continue
    if (entry.is !== "persons" && !mustStay(entry)) plan.remove.push({ name, link: entry })
  }
  return plan
}

const changeOf = ({ name, repository, clones }: WantedLink): MadeLink => ({ name, repository, clone: clones[0]! })

/** The plan as it would go. */
function foreseen({ make, replace, remove }: Plan, run: FolderRun): void {
  const { outcome } = run
  for (const wanted of [...make, ...replace.map((held) => held.wanted)]) tellThere(run, wanted)
  outcome.made.push(...make.map(changeOf))
  outcome.replaced.push(...replace.map(({ wanted, link }) => ({ ...changeOf(wanted), led_to: link.ledTo })))
  outcome.taken_away.push(...remove.map(({ name, link }) => ({ name, led_to: link.ledTo })))
}

/** Makes a wanted link and tells `made`. Where the name holds something by now, that decides what is told. */
async function makeWanted(folder: LinkFolder, wanted: WantedLink, run: FolderRun, made: () => void): Promise<void> {
  const { name, clones } = wanted
  try {
    await makeLinkFolder(folder)
    await makeLink(folder, name, clones[0]!)
    made()
    tellThere(run, wanted)
  } catch (error) {
    const there = await judgeEntry(folder, name)
    if (isRight(there, wanted)) {
      run.right += 1
      tellThere(run, wanted)
    } else if (there?.is === "persons") tellTaken(run, wanted, there)
    else run.outcome.failed.push({ name, why: whyOf(error) })
  }
}

async function replaceLink(folder: LinkFolder, held: Held & { wanted: WantedLink }, run: FolderRun): Promise<void> {
  const { name, link, wanted } = held
  const why = await removeLink(folder, name, link)
  if (why === undefined) {
    await makeWanted(folder, wanted, run, () => run.outcome.replaced.push({ ...changeOf(wanted), led_to: link.ledTo }))
  } else if (isRight(await judgeEntry(folder, wanted.name), wanted)) {
    run.right += 1
    tellThere(run, wanted)
  } else {
    run.outcome.failed.push({ name: wanted.name, why })
  }
}

/** The changes of a plan, one link each: new ones first, then those replaced, then those taken away. */
function changesOf(folder: LinkFolder, { make, replace, remove, asides }: Plan, run: FolderRun) {
  const { outcome } = run
  return [
    ...make.map((wanted) => ({
      name: wanted.name,
      change: () => makeWanted(folder, wanted, run, () => outcome.made.push(changeOf(wanted))),
    })),
    ...replace.map((held) => ({ name: held.wanted.name, change: () => replaceLink(folder, held, run) })),
    ...remove.map(({ name, link }) => ({
      name,
      change: async () => {
        const why = await removeLink(folder, name, link)
        if (why === undefined) outcome.taken_away.push({ name, led_to: link.ledTo })
        else outcome.failed.push({ name, why })
      },
    })),
    // What an interrupted run left under a private name; nobody is told of it but where it cannot go.
    ...asides.map((name) => ({
      name,
      change: async () => {
        const entry = await judgeEntry(folder, name)
        if (entry === undefined || entry.is === "persons") return
        const why = await removeLink(folder, name, entry)
        if (why !== undefined) outcome.failed.push({ name, why })
      },
    })),
  ]
}

/** Whether something that is no folder has the folder's name, so that nothing is done in it. */
async function isNoFolder({ disk, dir }: LinkFolder): Promise<boolean> {
  const look = await lookAt(disk, dir)
  return look !== undefined && look.kind !== "folder"
}

/**
 * Puts the folder of one project's links in order. A failure is told by the
 * name of its link and holds up no other; a cancellation ends between two.
 */
export async function orderFolder(folder: LinkFolder, wanted: Wanted, options: FolderOptions): Promise<FolderRun> {
  const outcome: FolderOutcome = {
    made: [],
    replaced: [],
    taken_away: [],
    taken: [],
    elsewhere: [],
    unnamed: [],
    failed: [],
  }
  const run: FolderRun = { outcome, right: 0 }
  outcome.unnamed.push(...wanted.unnamed)
  let plan: Plan
  try {
    if (await isNoFolder(folder)) return { ...run, outcome: { ...outcome, no_folder: true } }
    plan = await planned(folder, wanted, run, options)
  } catch (error) {
    outcome.failed.push({ why: whyOf(error) })
    return run
  }
  if (options.check) foreseen(plan, run)
  for (const { name, change } of options.check ? [] : changesOf(folder, plan, run)) {
    throwIfAborted(options.signal)
    try {
      // Looked at before each link, since another program can put a link or a file there at any time.
      if (await isNoFolder(folder)) {
        outcome.no_folder = true
        break
      }
      await change()
    } catch (error) {
      outcome.failed.push({ name, why: whyOf(error) })
    }
  }
  outcome.elsewhere.sort((a, b) => compareNames(a.name, b.name))
  return run
}
