import { basename, join, resolve } from "node:path"
import { throwIfAborted } from "../abort"
import { isGone } from "../layout/folders"
import { compareNames, nameKey } from "../layout/names"
import { whyOf } from "../moves/failures"
import { lookAt } from "../moves/identity"
import { makeLink, makeLinkFolder, removeLink } from "./change"
import { judgeEntry, type CloneLink, type Entry, type LinkFolder, type Persons } from "./entries"
import { isAsideName } from "./names"
import { isAtOrBelow } from "./places"
import type { OwnClone, Wanted, WantedLink } from "./wanted"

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

type Replacement = Held & { wanted: WantedLink }

/** What is to be done in the folder. */
type Plan = { make: WantedLink[]; replace: Replacement[]; remove: Held[]; asides: string[] }

/** What the wanted links say of the folder, before it is seen what each clone would be left with. */
type Draft = {
  entries: ReadonlyMap<string, Entry>
  /** The names that a wanted link has, or that are right as they are. */
  claimed: ReadonlySet<string>
  make: WantedLink[]
  replace: Replacement[]
}

const isRight = (entry: Entry | undefined, { clones }: WantedLink) =>
  entry?.is === "clone" && clones.includes(entry.clone)

const mustStay = (link: CloneLink) => link.is === "dead" && link.stays

/** Whether a name is one that a clone's link can have while not everything is seen. */
const isNameOf = (name: string, clone: string, { names }: OwnClone) =>
  [...names, basename(clone)].some((other) => nameKey(other) === nameKey(name))

function tellTaken({ outcome }: FolderRun, { name, repository }: WantedLink, { is, ...entry }: Persons): void {
  outcome.taken.push({ name, repository, ...entry })
}

/** Tells of a link that is there, by the name that it has, where others have its repository. */
function tellThere(
  { outcome }: FolderRun,
  { name, repository, elsewhere }: Pick<WantedLink, "name" | "repository" | "elsewhere">,
): void {
  if (elsewhere) outcome.elsewhere.push({ name, repository, projects: [...elsewhere] })
}

/** Counts and tells a link to a clone of the project's that stays as it is, whichever its name. */
function tellStays(run: FolderRun, { own }: Wanted, name: string, clone: string): void {
  run.right += 1
  tellThere(run, { ...own.get(clone)!, name })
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

/**
 * Takes of a draft only what leaves each clone of the project's a link, in an
 * order in which it can be done: a replacement waits until another link leads
 * where its name leads now. What cannot go for that stays and is told.
 */
function settle(
  { dir }: LinkFolder,
  wanted: Wanted,
  run: FolderRun,
  { entries, claimed, make, replace }: Draft,
  incomplete: boolean,
): Pick<Plan, "make" | "replace" | "remove"> {
  const plan: Pick<Plan, "make" | "replace" | "remove"> = { make, replace: [], remove: [] }
  // The links to the project's clones as they will be. One that goes by way of the folder is not counted,
  // since it can end with the one that goes.
  const there = new Map<string, string>()
  for (const [name, entry] of entries) {
    if (entry.is === "clone" && !isAtOrBelow(resolve(dir, entry.ledTo), dir)) there.set(name, entry.clone)
  }
  for (const { name, clones } of make) there.set(name, clones[0]!)
  const isSpare = (name: string, link: CloneLink) =>
    link.is !== "clone" ||
    !wanted.own.has(link.clone) ||
    [...there].some(([other, clone]) => other !== name && clone === link.clone)

  const waiting = [...replace]
  for (;;) {
    const at = waiting.findIndex(({ name, link }) => isSpare(name, link))
    if (at < 0) break
    const [next] = waiting.splice(at, 1)
    plan.replace.push(next!)
    there.delete(next!.name)
    there.set(next!.wanted.name, next!.wanted.clones[0]!)
  }
  for (const { name, link } of waiting) if (link.is === "clone") tellStays(run, wanted, name, link.clone)
  for (const [name, link] of entries) {
    if (claimed.has(name) || link.is === "persons" || mustStay(link)) continue
    if (link.is === "clone" && !isSpare(name, link)) tellStays(run, wanted, name, link.clone)
    else if (!incomplete) {
      plan.remove.push({ name, link })
      there.delete(name)
    }
  }
  return plan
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
  const claimed = new Set<string>()
  /** The clones that a wanted or a right link leads to, or that a new one is to lead to. */
  const linked = new Set<string>()
  for (const [name, entry] of unseen ? entries : []) {
    if (entry.is !== "clone") continue
    const told = wanted.own.get(entry.clone)
    if (!told || !isNameOf(name, entry.clone, told)) continue
    claimed.add(name)
    linked.add(entry.clone)
    tellStays(run, wanted, name, entry.clone)
  }
  const make: WantedLink[] = []
  const replace: Replacement[] = []
  for (const each of wanted.links) {
    const link = { ...each, clones: each.clones.filter((clone) => !linked.has(clone)) }
    if (link.clones.length === 0) continue
    const holder = await holderOf(folder, link.name, names)
    // A link that stays for another clone has the name.
    if (holder !== undefined && claimed.has(holder)) continue
    const entry = holder === undefined ? undefined : entries.get(holder)
    if (holder !== undefined) claimed.add(holder)
    if (entry === undefined) {
      make.push(link)
      linked.add(link.clones[0]!)
    } else if (entry.is === "persons") tellTaken(run, link, entry)
    else if (entry.is === "clone" && isRight(entry, link)) {
      run.right += 1
      tellThere(run, link)
      linked.add(entry.clone)
    } else if (!mustStay(entry)) {
      replace.push({ name: holder!, link: entry, wanted: link })
      linked.add(link.clones[0]!)
    }
  }
  const draft = { entries, claimed, make, replace }
  return { ...settle(folder, wanted, run, draft, incomplete), asides: all.filter(isAsideName) }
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
