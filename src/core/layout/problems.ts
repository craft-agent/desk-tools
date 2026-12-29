import { isRecord } from "../describe"
import { isPlainName } from "./names"

/** What a caller is told of each kind of problem: a fixed part of a sentence that holds nothing of the file. */
export const PROBLEM_PARTS = {
  not_text: "it is not UTF-8 text",
  not_json: "it is not valid JSON",
  too_large: "it is larger than a layout may be",
  same_key: "it gives one key twice in the same place",
  unknown_version: "its version is not one that can be read here",
  unknown_key: "it has a key that the format does not know",
  wrong_value: "a value in it is missing or of the wrong kind",
  bad_name: "a name in it is not one that a folder or a file may have",
  same_name: "two things that need names of their own have the same one",
  bad_form: "a form in it does not hold together",
  root: "its root is no absolute path to a folder that is there",
  area_folder: "an area it names is no folder of its own",
  same_area: "two areas it names are one folder",
  project_folder: "a project it names is not there, or is no folder of its own",
  same_project: "two projects it names are one folder",
} as const

export type ProblemKind = keyof typeof PROBLEM_PARTS

/**
 * One thing that is wrong with a layout. `where` and `detail` may hold names
 * and text of the file, so they are for a person at a terminal alone.
 */
export type LayoutProblem = {
  kind: ProblemKind
  /** Set when the problem lies inside an area whose name is a plain name. */
  area?: string
  /** The path in the file, such as `areas[1].projects[0].name`; empty for the file as a whole. */
  where: string
  /** One sentence for the person. */
  detail: string
}

/** A path into the file as a person reads it. */
export function wherePath(path: readonly PropertyKey[]): string {
  return path.reduce<string>((where, part) => {
    if (typeof part === "number") return `${where}[${part}]`
    return where === "" ? String(part) : `${where}.${String(part)}`
  }, "")
}

/** The name the file gives the area that a path leads into, if it leads into one. */
export function areaNameAt(value: unknown, path: readonly PropertyKey[]): unknown {
  const [key, at] = path
  if (key !== "areas" || typeof at !== "number" || !isRecord(value) || !Array.isArray(value.areas)) return undefined
  const area: unknown = value.areas[at]
  return isRecord(area) ? area.name : undefined
}

/**
 * Makes a problem. `area` is whatever the file holds as the name of the area
 * around it, and is kept only when it is a plain name, since a caller is told
 * it.
 */
export function layoutProblem(
  kind: ProblemKind,
  path: readonly PropertyKey[],
  detail: string,
  area?: unknown,
): LayoutProblem {
  const named = typeof area === "string" && isPlainName(area) ? { area } : {}
  return { kind, ...named, where: wherePath(path), detail }
}

type PublicProblem = Pick<LayoutProblem, "kind" | "area">

/**
 * What a caller may be told of problems: the kind and the area, each pair once,
 * in the order of first appearance. Where and why could name a project the
 * caller must not know of.
 */
export function publicProblems(problems: readonly LayoutProblem[]): PublicProblem[] {
  const pairs = new Map<string, PublicProblem>()
  for (const { kind, area } of problems) {
    const key = JSON.stringify([kind, area ?? null])
    if (!pairs.has(key)) pairs.set(key, area === undefined ? { kind } : { kind, area })
  }
  return [...pairs.values()]
}

/** The part of a sentence that tells a caller of these problems; pass it what `publicProblems` gives. */
export function publicSummary(problems: readonly PublicProblem[]): string {
  return problems
    .map(({ kind, area }) => `${PROBLEM_PARTS[kind]}${area === undefined ? "" : ` (in ${area})`}`)
    .join("; ")
}
