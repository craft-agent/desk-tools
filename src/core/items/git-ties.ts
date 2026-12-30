import { constants, type Stats } from "node:fs"
import { open } from "node:fs/promises"
import { basename, isAbsolute, join, posix } from "node:path"
import { isGone } from "../layout/folders"
import { nameKey } from "../layout/names"
import { climbsOut } from "./move-breaks"
import { statsAt } from "./stats"

export const GIT_TIE_KINDS = ["linked_worktree", "has_worktrees", "separate_repository"] as const

/** Something in an item that git has tied to its place: a move would break the way from one side to the other. */
export type GitTie = { path: string; kind: (typeof GIT_TIE_KINDS)[number] }

/** What git keeps a repository in, or points to one with. */
const GIT_NAME = ".git"

/** The most read of a `.git` file: its one line holds a path and no more. */
const MAX_GIT_FILE_BYTES = 4096

/** The line a `.git` file points to its repository with. */
const GITDIR_LINE = /^gitdir: (.+)$/s

function firstLine(content: string): string {
  return content.split("\n", 1)[0]!.trimEnd()
}

/** Where git keeps a linked worktree; the repository of a submodule lies in `modules`. */
const WORKTREE_PATH = /(?:^|\/)worktrees\/[^/]+$/

/** How the file ends that a repository records one linked worktree in. */
const RECORD_END = "/gitdir"

/** The record of one linked worktree; the group is the repository's folder. */
const WORKTREE_RECORD = /^(?:(.*)\/)?worktrees\/[^/]+\/gitdir$/s

/** A path that leads through a `.git`; the group is what holds it. */
const THROUGH_GIT = /^(?:(.*)\/)?\.git(?:\/|$)/s

/**
 * Whether a folder, no link, has the form of what git keeps a repository in: a
 * regular file `HEAD` beside the folders `objects` and `refs`.
 */
export async function hasGitForm(folder: string): Promise<boolean> {
  if (!(await statsAt(folder))?.isDirectory()) return false
  const [head, objects, refs] = await Promise.all(
    ["HEAD", "objects", "refs"].map((name) => statsAt(join(folder, name))),
  )
  return head?.isFile() === true && objects?.isDirectory() === true && refs?.isDirectory() === true
}

/**
 * Whether the folder at a path is a repository, which moves whole or not at
 * all: it is called `.git`, or it or its `.git` has the form of what git keeps.
 * A caller has to mind that a name can come from outside. A sent file, link or
 * folder called `.git` therefore makes no repository of the folder it lies in,
 * while a folder itself of that name counts whatever it holds. Nothing is
 * opened and no link followed, and what cannot be looked at is not taken for
 * one.
 */
export async function isRepository(at: string): Promise<boolean> {
  if (!(await statsAt(at))?.isDirectory()) return false
  if (nameKey(basename(at)) === GIT_NAME) return true
  return (await hasGitForm(at)) || (await hasGitForm(join(at, GIT_NAME)))
}

/**
 * Whether a folder holds a `.git` file that points to a repository, as a linked
 * worktree and a submodule do; one that cannot be read counts as such. A sent
 * file can say so as well, which a caller has to mind as with `isRepository`.
 */
export async function pointsToRepository(at: string): Promise<boolean> {
  try {
    return GITDIR_LINE.test(firstLine(await readStart(join(at, GIT_NAME))))
  } catch (error) {
    return !isGone(error)
  }
}

/**
 * What the `.git` file of a folder `depth` levels below an item ties that
 * folder to, or `undefined` where a move of the item would break nothing.
 */
export function gitFileTie(content: string, depth: number): "linked_worktree" | "separate_repository" | undefined {
  const target = GITDIR_LINE.exec(firstLine(content))?.[1]
  if (target === undefined) return undefined
  if (WORKTREE_PATH.test(target)) return "linked_worktree"
  return isAbsolute(target) || climbsOut(target, depth) ? "separate_repository" : undefined
}

/**
 * The folder whose repository has a linked worktree, as the file at `path`
 * records it, or `undefined` where the file is no such record: what holds the
 * `.git` where the repository lies in one, else the repository's own folder.
 * Both paths lie in the item.
 */
export function worktreeHolder(path: string): string | undefined {
  const record = path.endsWith(RECORD_END) ? WORKTREE_RECORD.exec(path) : null
  if (record === null) return undefined
  const repository = record[1] ?? ""
  const git = THROUGH_GIT.exec(repository)
  return git === null ? repository || "." : (git[1] ?? ".")
}

/** The start of a file, opened so that neither a link nor a FIFO can take the call along. */
async function readStart(file: string): Promise<string> {
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    if (!(await handle.stat()).isFile()) return ""
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(MAX_GIT_FILE_BYTES), 0, MAX_GIT_FILE_BYTES, 0)
    return buffer.toString("utf8", 0, bytesRead)
  } finally {
    await handle.close()
  }
}

/**
 * Finds the ties of one item among the entries that its walk meets: `stats` is
 * what `lstat` says of an entry, `path` where it lies in the item with "/"
 * between the names and `file` where it lies on the disk. A repository is told
 * once, however many worktrees it has. `"unreadable"` is a `.git` file that
 * cannot be opened or read, of which nothing is known.
 */
export function gitTieFinder(): (
  stats: Pick<Stats, "isFile">,
  path: string,
  file: string,
) => Promise<GitTie | "unreadable" | undefined> {
  const holders = new Set<string>()
  return async (stats, path, file) => {
    if (!stats.isFile()) return undefined
    const holder = worktreeHolder(path)
    if (holder !== undefined) {
      if (holders.has(holder)) return undefined
      holders.add(holder)
      return { path: holder, kind: "has_worktrees" }
    }
    if (posix.basename(path) !== GIT_NAME) return undefined
    let content: string
    try {
      content = await readStart(file)
    } catch (error) {
      return isGone(error) ? undefined : "unreadable"
    }
    const folder = posix.dirname(path)
    const kind = gitFileTie(content, folder === "." ? 0 : folder.split("/").length)
    return kind === undefined ? undefined : { path: folder, kind }
  }
}
