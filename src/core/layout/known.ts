import type { ProjectForm } from "./check"
import type { Desk } from "./desk"
import { nameKey } from "./names"

/** What git keeps in a project that a person has under it; discarding one as unknown would lose its history. */
export const GIT_ENTRIES = [".git", ".gitignore", ".gitattributes", ".gitmodules"] as const

const meansOneOf = (name: string, names: readonly string[]) => names.some((other) => nameKey(other) === nameKey(name))

/** Whether a name means one of the entries that git keeps in a project, as a volume compares names. */
export function isGitEntry(name: string): boolean {
  return meansOneOf(name, GIT_ENTRIES)
}

/** Whether a name in a project's folder means one that its form knows, as a volume compares names. */
export function isKnownInProject({ layout }: Desk, form: ProjectForm, name: string): boolean {
  const { folders, guide } = layout
  const known = [...form.kept, ...form.other, folders.drafts, folders.trash, guide]
  return meansOneOf(name, folders.cloneLinks === undefined ? known : [...known, folders.cloneLinks])
}
