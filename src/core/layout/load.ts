import { throwIfAborted } from "../abort"
import { checkLayout, versionProblem, type CheckedLayout } from "./check"
import { readLayoutFile } from "./file"
import { findAreas, resolveRoot, type LayoutArea } from "./folders"
import { areaNameAt, layoutProblem, type LayoutProblem } from "./problems"
import { repeatedKeys } from "./same-keys"
import { layoutFileSchema, schemaProblems } from "./schema"

export type Layout = {
  file: string
  /** The real path. */
  root: string
  folders: { drafts: string; inbox: string; trash: string }
  guide: string
  audiences: CheckedLayout["audiences"]
  areas: readonly LayoutArea[]
}

export type LayoutReading =
  | { state: "missing" }
  | { state: "unreadable"; detail: string }
  | { state: "invalid"; problems: LayoutProblem[] }
  | { state: "ready"; layout: Layout }

function sameKeyProblems(text: string, value: unknown): LayoutProblem[] {
  return repeatedKeys(text).map((path) => {
    const detail = `The key "${String(path.at(-1))}" is given twice; only the last would count.`
    return layoutProblem("same_key", path, detail, areaNameAt(value, path))
  })
}

async function judgeContent(
  file: string,
  { text, value }: { text: string; value: unknown },
  signal: AbortSignal | undefined,
): Promise<LayoutReading> {
  const version = versionProblem(value)
  if (version !== undefined) return { state: "invalid", problems: [version] }
  const repeated = sameKeyProblems(text, value)
  const shaped = layoutFileSchema.safeParse(value)
  if (!shaped.success) return { state: "invalid", problems: [...repeated, ...schemaProblems(shaped.error, value)] }

  const { drafts, inbox, trash } = shaped.data
  const checked = checkLayout(shaped.data)
  const judged = [...repeated, ...checked.problems]
  const root = await resolveRoot(shaped.data.root)
  if (root === undefined) {
    const detail = `"${shaped.data.root}" is no absolute path to a folder that is there.`
    return { state: "invalid", problems: [...judged, layoutProblem("root", ["root"], detail)] }
  }
  const found = await findAreas(root, checked.areas, signal)
  const problems = [...judged, ...found.problems]
  if (problems.length > 0) return { state: "invalid", problems }
  return {
    state: "ready",
    layout: {
      file,
      root,
      folders: { drafts: drafts.folder, inbox: inbox.folder, trash: trash.folder },
      guide: checked.guide,
      audiences: checked.audiences,
      areas: found.areas,
    },
  }
}

async function readingOf(file: string, signal: AbortSignal | undefined): Promise<LayoutReading> {
  const content = await readLayoutFile(file, signal)
  if (content.state === "broken") return { state: "invalid", problems: [content.problem] }
  return content.state === "parsed" ? judgeContent(file, content, signal) : content
}

/**
 * Reads the layout and says which of its states holds; it throws only for a
 * cancellation. Every problem that can be told at once is, so that a person
 * corrects the file in one go.
 */
export async function loadLayout(file: string, signal?: AbortSignal): Promise<LayoutReading> {
  throwIfAborted(signal)
  const reading = await readingOf(file, signal)
  throwIfAborted(signal)
  return reading
}
