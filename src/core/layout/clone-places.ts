import { sep } from "node:path"
import { rootPath } from "./folders"
import { nameKey } from "./names"
import { layoutProblem, type LayoutProblem } from "./problems"

/** A folder that the layout names for clones: as the file gives it, and the absolute path that stands for. */
export type ClonePlace = { given: string; at: string }

const namesOf = (path: string) =>
  path
    .split(sep)
    .filter((name) => name !== "")
    .map(nameKey)

const startsWith = (names: readonly string[], start: readonly string[]) => start.every((name, at) => name === names[at])

/** What is wrong where a path for clones is the desk, lies in it or holds it, told by the names alone. */
function deskFault(given: string, path: string, roots: readonly string[]): string | undefined {
  const names = namesOf(path)
  const desks = roots.map(namesOf)
  if (desks.some((desk) => startsWith(names, desk))) {
    return `"${given}" lies on the desk. Name folders outside of it.`
  }
  if (desks.some((desk) => startsWith(desk, names))) return `"${given}" holds the desk. Name a folder below it.`
  return undefined
}

/**
 * The places for clones that the file names, and what is wrong with them. Only
 * the text is judged, so that no folder for clones, which can lie on a drive
 * that does not answer, is looked at. `roots` are the paths the desk's root is
 * known by.
 */
export function judgeClonePlaces(
  clones: readonly string[],
  roots: readonly (string | undefined)[],
  home?: string,
): { places: ClonePlace[]; problems: LayoutProblem[] } {
  const places: ClonePlace[] = []
  const problems: LayoutProblem[] = []
  const known = roots.filter((root) => root !== undefined)
  for (const [index, given] of clones.entries()) {
    const at = rootPath(given, home)
    const fault = at === undefined ? `"${given}" is no absolute path, nor one below "~/".` : deskFault(given, at, known)
    if (fault === undefined) places.push({ given, at: at! })
    else problems.push(layoutProblem("wrong_value", ["clones", index], fault))
  }
  return { places, problems }
}
