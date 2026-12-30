import type { Dirent } from "node:fs"
import { open, readdir } from "node:fs/promises"
import { join } from "node:path"
import { throwIfAborted } from "../abort"
import { isAbortError } from "../errors"
import { hasGitForm } from "../items/git-ties"
import { isSpent, walkBudget, type WalkBudget, type WalkLimits } from "../items/walk"
import { readAtMost } from "../json-file"
import type { ClonePlace } from "../layout/clone-places"
import { folderAt } from "../layout/folders"
import { compareNames, isDotName } from "../layout/names"
import { READ_FLAGS } from "../moves/disk"
import type { RepositoryAddress } from "./address"
import { reachedPlace } from "./places"
import { remoteAddress } from "./remote-address"

/** The limits of a search, as docs/conventions.md gives them: folders that are listed, and time. */
export const CLONE_LIMITS: WalkLimits = { entries: 20_000, ms: 10_000 }

/** How far below a place a clone is looked for. */
export const CLONE_LEVELS = 6

const MAX_CONFIG_BYTES = 1024 * 1024

const GIT_FOLDER = ".git"

/** What package managers fill, where no clone of anybody's own lies. */
const PACKAGES_FOLDER = "node_modules"

export type Clone = { path: string; address: RepositoryAddress }

export type FoundClones = {
  /** By path. */
  clones: Clone[]
  /** The places that are not there, cannot be listed or lead to the desk, as the layout gives them. */
  unread: string[]
  /** The search stopped at its limit. */
  incomplete: boolean
}

/** A folder to look at; `given` is set for a place itself. */
type Folder = { at: string; levels: number; given?: string }

/** The text of a clone's settings, `undefined` where it has none that can be taken: a link, too large or no text. */
async function settingsOf(clone: string, signal: AbortSignal | undefined): Promise<string | undefined> {
  try {
    const handle = await open(join(clone, GIT_FOLDER, "config"), READ_FLAGS)
    try {
      const stats = await handle.stat()
      if (!stats.isFile() || stats.size > MAX_CONFIG_BYTES) return undefined
      const bytes = await readAtMost(handle, stats.size, signal)
      if (bytes.includes(0)) return undefined
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes)
    } finally {
      await handle.close()
    }
  } catch (error) {
    if (isAbortError(error)) throw error
    return undefined
  }
}

async function entriesOf(at: string): Promise<Dirent[] | undefined> {
  try {
    return await readdir(at, { withFileTypes: true })
  } catch {
    return undefined
  }
}

/** The names of the folders in a folder that a clone can lie in or be. A link is no folder here. */
function foldersIn(entries: readonly Dirent[]): string[] {
  return entries
    .filter((entry) => entry.isDirectory() && !isDotName(entry.name) && entry.name !== PACKAGES_FOLDER)
    .map(({ name }) => name)
    .sort()
}

/**
 * What a folder is: a clone, another kind of repository, which nothing is
 * looked for in, or a folder that clones can lie in.
 */
async function kindOfFolder(at: string, entries: readonly Dirent[]): Promise<"clone" | "closed" | "open"> {
  const names = new Set(entries.map(({ name }) => name))
  if (names.has(GIT_FOLDER)) return (await hasGitForm(join(at, GIT_FOLDER))) ? "clone" : "closed"
  return names.has("HEAD") && (await hasGitForm(at)) ? "closed" : "open"
}

/**
 * The clones that lie in the places, or that a place itself is. No program is
 * run and nothing of a clone is read but the settings of its repository.
 * `root` is the desk's, which no place may lead to.
 */
export async function findClones(
  places: readonly ClonePlace[],
  root: string,
  signal?: AbortSignal,
  budget: WalkBudget = walkBudget(CLONE_LIMITS),
): Promise<FoundClones> {
  const clones: Clone[] = []
  const unread = new Set<string>()
  const seen = new Set<string>()
  const queue: Folder[] = []
  let incomplete = false
  for (const { given, at } of places) {
    throwIfAborted(signal)
    if (isSpent(budget)) {
      incomplete = true
      break
    }
    const reached = await reachedPlace(at, root)
    if (reached === undefined) unread.add(given)
    else queue.push({ given, at: reached, levels: CLONE_LEVELS })
  }
  // Level by level over all places, so that a folder is first met by its shortest way, and once.
  for (const { at, levels, given } of queue) {
    throwIfAborted(signal)
    const id = await folderAt(at)
    if (id !== undefined && seen.has(id)) continue
    if (isSpent(budget)) {
      incomplete = true
      break
    }
    budget.entries -= 1
    const entries = id === undefined ? undefined : await entriesOf(at)
    if (entries === undefined) {
      if (given !== undefined) unread.add(given)
      continue
    }
    seen.add(id!)
    const kind = await kindOfFolder(at, entries)
    if (kind === "clone") {
      const settings = await settingsOf(at, signal)
      const address = settings === undefined ? undefined : remoteAddress(settings)
      if (address !== undefined) clones.push({ path: at, address })
    }
    if (kind !== "open" || levels === 0) continue
    for (const name of foldersIn(entries)) queue.push({ at: join(at, name), levels: levels - 1 })
  }
  clones.sort((a, b) => compareNames(a.path, b.path))
  return { clones, unread: [...unread], incomplete }
}
