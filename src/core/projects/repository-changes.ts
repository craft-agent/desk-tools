import { z } from "zod"
import { requireNotBoth, requireOnce } from "../records/name-changes"
import { valueProblems } from "../records/read"
import { invalid, unholdableError } from "../records/refusals"
import {
  entryKey,
  repositoryEntry,
  repositoryTextSchema,
  writtenEntry,
  writtenText,
  type RepositoryEntry,
} from "./record"

/** What a call that changes a record says of its repositories. */
export type RepositoryChanges = {
  add_repositories?: readonly string[]
  remove_repositories?: readonly string[]
}

const addressesSchema = z.object({
  add_repositories: z.array(repositoryTextSchema).optional(),
  remove_repositories: z.array(repositoryTextSchema).optional(),
})

const written = (texts: readonly string[] = []) => texts.map(writtenText)

const keysOf = (entries: readonly string[]) => new Set(entries.map(entryKey))

/** What tells two entries apart by their addresses, whatever their marks. */
const addressKey = (entry: string) => entryKey(writtenEntry({ ...repositoryEntry(entry)!, leftOut: false }))

/**
 * Refuses a text that is no address, quoting none of them since one can hold a
 * password, an entry that the call names twice, and an address that it adds with
 * both marks. Every other function here takes texts that have passed it.
 */
export function requireRepositoriesOnce(args: RepositoryChanges): void {
  const problems = valueProblems(args, addressesSchema)
  if (problems.length > 0) throw unholdableError(problems)
  const added = written(args.add_repositories)
  const removed = written(args.remove_repositories)
  requireOnce(added, addressKey, "added")
  requireOnce(removed, entryKey, "taken out")
  requireNotBoth(added, removed, entryKey)
}

/** Refuses a call that takes out an entry which the record does not have. */
export function requireRepositoriesTakenOut(args: RepositoryChanges, held: readonly RepositoryEntry[]): void {
  const there = keysOf(held.map(writtenEntry))
  const missing = written(args.remove_repositories).find((entry) => !there.has(entryKey(entry)))
  if (missing === undefined) return
  throw invalid(
    `The record has no repository "${missing}" to take out. Give one in remove_repositories as a view gives it.`,
  )
}

/** Refuses a call that adds an address which the record has and keeps, with either mark. */
export function requireNewRepositories(args: RepositoryChanges, held: readonly RepositoryEntry[]): void {
  const removed = keysOf(written(args.remove_repositories))
  const kept = held.filter((entry) => !removed.has(entryKey(writtenEntry(entry))))
  const there = (wanted: RepositoryEntry) =>
    kept.find((entry) => entryKey(writtenEntry(entry)) === entryKey(writtenEntry(wanted)))
  for (const given of (args.add_repositories ?? []).map((text) => repositoryEntry(text)!)) {
    if (there(given)) throw invalid(`"${writtenEntry(given)}" is there already.`)
    const other = there({ ...given, leftOut: !given.leftOut })
    if (other === undefined) continue
    throw invalid(
      `"${writtenEntry(given)}" is there already, as "${writtenEntry(other)}". Take that one out in the same call.`,
    )
  }
}

/**
 * The texts of a record's entries as a call leaves them: those that stay as the
 * file has them, then those that come.
 */
export function editedRepositories(held: readonly string[], args: RepositoryChanges): string[] {
  const removed = keysOf(written(args.remove_repositories))
  const kept = held.filter((text) => !removed.has(entryKey(writtenText(text))))
  return [...kept, ...written(args.add_repositories)]
}
