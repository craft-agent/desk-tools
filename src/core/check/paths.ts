import type { Stats } from "node:fs"
import { lstat, readdir } from "node:fs/promises"
import { dirname, join } from "node:path"
import { throwIfAborted } from "../abort"
import { isRepository } from "../items/git-ties"
import { isLayoutFolder } from "../items/places"
import { isSpent, type WalkBudget } from "../items/walk"
import type { ProjectForm } from "../layout/check"
import type { AreaProjects, Desk, Project } from "../layout/desk"
import { isGone } from "../layout/folders"
import { nameKey } from "../layout/names"
import { shownAreas } from "../layout/view"
import { mentionsIn, type Mention } from "./mentions"
import type { LineFound, Prose } from "./prose"

/** The desk and the projects this caller sees of it, which bound what a path may be followed to. */
export type Reach = { desk: Desk; listed: readonly AreaProjects[] }

/** Where a guide lies: the names from the desk's root, and the project whose guide it is. */
export type GuideHome = { parts: readonly string[]; project?: Project }

/** The time that the guides of a call share for their looks, and whether anything was left unlooked at for it. */
export type Allowance = { budget: WalkBudget; reached: boolean }

/** The last name of a reading, which is not there, and the folder it was looked for in. */
type Gap = { folder: string; name: string }

/**
 * What a look for a path gives: its gaps, one for each reading that lacks the
 * last name alone, where it is missing; `silent` where it is there or that may
 * not be told; `unfollowable` where its spelling does not say where it leads.
 */
type Verdict = Gap[] | "silent" | "unfollowable"

/** Whether the time for looks is over, which is then told. */
export function isOver(allowance: Allowance): boolean {
  if (!isSpent(allowance.budget)) return false
  allowance.reached = true
  return true
}

/** Answers each question about a path once, however often a guide asks it. */
function once<T>(ask: (path: string) => Promise<T>): (path: string) => Promise<T> {
  const answers = new Map<string, Promise<T>>()
  return (path) => {
    const answer = answers.get(path) ?? ask(path)
    answers.set(path, answer)
    return answer
  }
}

async function statsOrWhy(path: string): Promise<Stats | "gone" | "unseen"> {
  try {
    return await lstat(path)
  } catch (error) {
    return isGone(error) ? "gone" : "unseen"
  }
}

/** The looks of one guide. */
function looks() {
  return {
    stats: once(statsOrWhy),
    repository: once(isRepository),
    keys: once((folder) =>
      readdir(folder).then(
        (names) => names.map(nameKey),
        () => undefined,
      ),
    ),
  }
}

type Looks = ReturnType<typeof looks>

/**
 * What the layout names that need not be there, by `nameKey`: its folders and
 * the further names of a form; of forms, only those that the result of a view
 * would give.
 */
function layoutNames({ desk, listed }: Reach): ReadonlySet<string> {
  const { folders, areas } = desk.layout
  const forms = shownAreas(desk, listed).flatMap(({ area, projects }) => [
    area.form,
    ...projects.map((project) => project.form),
  ])
  const names = [
    ...Object.values(folders),
    ...areas.map((area) => area.name),
    ...forms.flatMap((form) => [...form.kept, ...form.other]),
  ]
  return new Set(names.map(nameKey))
}

function isKnownInProject({ desk }: Reach, form: ProjectForm, name: string): boolean {
  const { folders, guide } = desk.layout
  const known = [...form.kept, ...form.other, folders.drafts, folders.trash, guide]
  return known.some((other) => nameKey(other) === nameKey(name))
}

/**
 * The names from the desk's root that a path leads to from a folder, or
 * `undefined` where it climbs off the desk, or back out of a name of its own,
 * which only a look at that name could settle.
 */
function followed(base: readonly string[], names: readonly string[]): string[] | undefined {
  const at = [...base]
  let descended = false
  for (const name of names) {
    if (name === ".") continue
    if (name !== "..") {
      at.push(name)
      descended = true
    } else if (descended || at.pop() === undefined) return undefined
  }
  return at
}

/**
 * Whether these names may be looked at, told without looking. A way is opened
 * by the exact spelling alone and closed by any, since on some volumes another
 * spelling is another folder.
 */
function isReachable({ desk, listed }: Reach, parts: readonly string[]): boolean {
  const { folders, guide } = desk.layout
  const [first, second] = parts
  if (first === undefined) return true
  if (parts.some((part) => isLayoutFolder(desk, "trash", part))) return false
  if (first === folders.inbox) return desk.sight.inbox
  if (first === folders.drafts) return desk.sight.drafts
  const entry = listed.find(({ area }) => area.name === first)
  if (entry === undefined) return parts.length === 1 && first === guide
  const shown = desk.sight.area(entry.area) || entry.projects.length > 0
  if (second === undefined || (parts.length === 2 && second === guide)) return shown
  return entry.projects.some((project) => project.name === second) || (!entry.leftOut && !entry.unreadable)
}

/**
 * Where a look along the names finds that nothing is there: how many names lead
 * to it; `undefined` where something is there, or a link, a repository or the
 * system ends the way.
 */
async function absentAt({ desk }: Reach, parts: readonly string[], look: Looks): Promise<number | undefined> {
  let at = desk.layout.root
  // The desk's own folders, down to a project's, are no repositories, also where somebody keeps them under git.
  const deskFolders = desk.layout.areas.some((area) => area.name === parts[0]) ? 2 : 1
  for (const [index, name] of parts.entries()) {
    at = join(at, name)
    const stats = await look.stats(at)
    if (stats === "gone") return index + 1
    if (stats === "unseen" || index === parts.length - 1) return undefined
    if (!stats.isDirectory()) return stats.isSymbolicLink() ? undefined : index + 2
    if (index >= deskFolders && (await look.repository(at))) return undefined
  }
  return undefined
}

async function isEntry(reach: Reach, parts: readonly string[], look: Looks): Promise<boolean> {
  if (!isReachable(reach, parts)) return false
  const stats = await look.stats(join(reach.desk.layout.root, ...parts))
  return typeof stats !== "string"
}

/**
 * A path has up to two readings, from the guide's folder and from the desk's
 * root, and is missing only where every reading it has may be looked at and
 * finds nothing: a finding that rested on what the caller may not know would
 * tell it.
 */
async function judged(reach: Reach, home: GuideHome, path: string, link: boolean, look: Looks): Promise<Verdict> {
  const { root, folders, areas } = reach.desk.layout
  const names = path.split("/").filter((name) => name !== "")
  const first = names[0]
  if (first === undefined) return "silent"
  const readings: (string[] | undefined)[] = []
  const rootNames = [folders.drafts, folders.inbox, ...areas.map((area) => area.name)]
  if (rootNames.includes(first)) readings.push(followed([], names))
  // Elsewhere a `/` also joins what is no path of this desk, such as `owner/name` or `text/html`.
  const fromHome =
    link ||
    first === "." ||
    first === ".." ||
    (home.project !== undefined && isKnownInProject(reach, home.project.form, first)) ||
    (await isEntry(reach, [...home.parts, first], look))
  if (fromHome) readings.push(followed(home.parts, names))
  if (readings.length === 0) return "silent"
  const followable = readings.filter((parts) => parts !== undefined)
  if (followable.length < readings.length) return "unfollowable"
  if (!followable.every((parts) => isReachable(reach, parts))) return "silent"
  const gaps: Gap[] = []
  for (const parts of followable) {
    const depth = await absentAt(reach, parts, look)
    if (depth === undefined) return "silent"
    // Only a way that the system could follow to its end is short enough to be spread into a call.
    if (depth === parts.length) gaps.push({ folder: dirname(join(root, ...parts)), name: parts.at(-1)! })
  }
  return gaps
}

/**
 * Whether a name that starts as the missing one and goes on can be in its
 * folder: only then is a name with a space worth looking for, so that a long
 * run of code costs a list of names and no look for each of its words. Neither
 * the desk's root nor an area with something closed or unlisted is listed,
 * since what else lies there is not to show in a finding.
 */
async function goesOn({ desk, listed }: Reach, { folder, name }: Gap, look: Looks): Promise<boolean> {
  const partly = listed.some(({ area, leftOut, unreadable }) => (leftOut || unreadable) && area.path === folder)
  if (folder === desk.layout.root || partly) return true
  const start = nameKey(name)
  const keys = await look.keys(folder)
  return keys === undefined || keys.some((key) => key.length > start.length && key.startsWith(start))
}

/**
 * Whether a mention is of a path that is not there. A word of code is taken for
 * the start of a name with a space as well, and reported only where none of
 * those is there or may be.
 */
async function isMissing(
  reach: Reach,
  home: GuideHome,
  { longer }: Mention,
  verdict: Verdict,
  look: Looks,
  allowance: Allowance,
): Promise<boolean> {
  if (typeof verdict === "string") return false
  if (longer === undefined) return true
  let possible = false
  for (const gap of verdict) possible ||= await goesOn(reach, gap, look)
  if (!possible) return true
  for (const name of longer()) {
    if (isOver(allowance) || (await judged(reach, home, name, false, look)) === "silent") return false
  }
  return true
}

/** The paths that a guide names and that are not there, by line, as far as the time for looks lasts. */
export async function missingPaths(
  reach: Reach,
  home: GuideHome,
  prose: Prose,
  allowance: Allowance,
  signal?: AbortSignal,
): Promise<LineFound[]> {
  const declared = layoutNames(reach)
  const look = looks()
  const verdicts = once((key) => judged(reach, home, key.slice(1), key[0] === "l", look))
  const missing = new Map<string, LineFound>()
  for (const mention of mentionsIn(prose)) {
    throwIfAborted(signal)
    const { path, line, link } = mention
    const names = path.split("/").filter((name) => name !== "" && name !== ".")
    // Such a folder comes with its first file, and a further name is allowed, not asked for: a guide may name both.
    if (names.length === 1 && declared.has(nameKey(names[0]!))) continue
    const found = `${line} ${path}`
    if (missing.has(found)) continue
    if (isOver(allowance)) break
    const verdict = await verdicts(`${link ? "l" : "c"}${path}`)
    if (await isMissing(reach, home, mention, verdict, look, allowance)) missing.set(found, { line, text: path })
  }
  return [...missing.values()]
}
