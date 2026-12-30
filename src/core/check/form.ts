import type { Dirent } from "node:fs"
import { join } from "node:path"
import { withinPathBytes } from "../items/fields"
import { readEntries } from "../items/places"
import { statsAt } from "../items/stats"
import { MAX_NAMED } from "../items/walk"
import type { Desk, Project } from "../layout/desk"
import { guideState } from "../layout/guide"
import { nameKey } from "../layout/names"

/** What git keeps in a project that a person has under it; discarding one as unknown would lose its history. */
const GIT_ENTRIES = [".git", ".gitignore", ".gitattributes", ".gitmodules"] as const

/** What to put right in a project's folders; what has nothing to say is left out. */
export type FormFindings = {
  missing?: string[]
  no_folder?: string[]
  unknown?: string[]
  unknown_total?: number
  unreadable?: true
}

/**
 * The entry that a name means to the volume, or `undefined` where a look at
 * the name finds nothing: `docs` and an entry `Docs` are one on a volume that
 * folds case, and two on one that does not.
 */
async function entryMeant(dir: string, name: string, entries: readonly Dirent[]): Promise<Dirent | undefined> {
  const exact = entries.find((entry) => entry.name === name)
  if (exact !== undefined) return exact
  const alike = entries.filter((entry) => nameKey(entry.name) === nameKey(name))
  if (alike.length === 0 || (await statsAt(join(dir, name))) === undefined) return undefined
  return alike.find((entry) => entry.name.normalize() === name.normalize()) ?? alike[0]
}

/**
 * The names of a project's own entries, one level, held against its form. A
 * required guide is missing only where there is nothing at all under its name:
 * what is there and no guide is a finding of the guide.
 */
export async function checkForm(desk: Desk, { dir, form }: Project, signal?: AbortSignal): Promise<FormFindings> {
  const entries = await readEntries(dir, signal)
  if (entries === "unread") return { unreadable: true }
  const { folders, guide } = desk.layout
  const required = new Set(form.required.map(nameKey))
  const known = new Set<string>()
  const missing: string[] = []
  const noFolder: string[] = []
  for (const name of [...form.kept, folders.drafts, folders.trash]) {
    const entry = await entryMeant(dir, name, entries)
    if (entry === undefined) {
      if (required.has(nameKey(name))) missing.push(name)
      continue
    }
    known.add(entry.name)
    if (!entry.isDirectory()) noFolder.push(entry.name)
  }
  for (const name of [...form.other, guide, ...GIT_ENTRIES]) {
    const entry = await entryMeant(dir, name, entries)
    if (entry !== undefined) known.add(entry.name)
  }
  if (required.has(nameKey(guide)) && (await guideState(desk, dir, signal)) === "none") missing.push(guide)
  const unknown = entries.map(({ name }) => name).filter((name) => !known.has(name))
  return {
    ...(missing.length > 0 && { missing }),
    ...(noFolder.length > 0 && { no_folder: noFolder }),
    ...(unknown.length > 0 && {
      unknown: withinPathBytes(unknown.slice(0, MAX_NAMED)),
      unknown_total: unknown.length,
    }),
  }
}
