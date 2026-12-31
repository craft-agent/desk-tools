import { throwIfAborted } from "../abort"
import { checkLayout, versionProblem, type CheckedLayout } from "./check"
import { judgeClonePlaces, type ClonePlace } from "./clone-places"
import { readLayoutFile } from "./file"
import { findAreas, resolveRoot, rootFolderProblems, rootPath, type LayoutArea } from "./folders"
import { areaNameAt, layoutProblem, type LayoutProblem } from "./problems"
import { repeatedKeyDetail, repeatedKeys } from "./same-keys"
import { layoutFileSchema, schemaProblems, type LayoutFile } from "./schema"

export type Layout = {
  file: string
  /** The real path. */
  root: string
  /** The absolute path the file's root stands for, which can reach the desk through a link. */
  givenRoot: string
  /** `cloneLinks` is a folder in each project; the others are the desk's. */
  folders: { drafts: string; inbox: string; trash: string; records?: string; people?: string; cloneLinks?: string }
  guide: string
  audiences: CheckedLayout["audiences"]
  areas: readonly LayoutArea[]
  /** The folders off the desk that hold clones; none where the file names none. */
  clones: readonly ClonePlace[]
}

/** `shape` is what the file says, there as soon as it has the right shape, for what makes a layout's folders. */
export type LayoutReading =
  | { state: "missing" }
  | { state: "unreadable"; detail: string }
  | { state: "invalid"; problems: LayoutProblem[]; shape?: LayoutFile }
  | { state: "ready"; layout: Layout; shape: LayoutFile }

function sameKeyProblems(text: string, value: unknown): LayoutProblem[] {
  return repeatedKeys(text).map((path) => {
    return layoutProblem("same_key", path, repeatedKeyDetail(path), areaNameAt(value, path))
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

  const shape = shaped.data
  const { drafts, inbox, trash, records, people, clone_links } = shape
  const named = {
    drafts: drafts.folder,
    inbox: inbox.folder,
    ...(records && { records: records.folder }),
    ...(people && { people: people.folder }),
  }
  const checked = checkLayout(shape)
  const judged = [...repeated, ...checked.problems]
  const givenRoot = rootPath(shape.root)
  const root = await resolveRoot(shape.root)
  const clones = judgeClonePlaces(shape.clones ?? [], [givenRoot, root])
  if (givenRoot === undefined || root === undefined) {
    const detail = `"${shape.root}" is no absolute path to a folder that is there.`
    const problems = [...judged, layoutProblem("root", ["root"], detail), ...clones.problems]
    return { state: "invalid", problems, shape }
  }
  const found = await findAreas(root, checked.areas, signal)
  const atRoot = await rootFolderProblems(root, named, found.areas)
  const problems = [...judged, ...found.problems, ...atRoot, ...clones.problems]
  if (problems.length > 0) return { state: "invalid", problems, shape }
  return {
    state: "ready",
    shape,
    layout: {
      file,
      root,
      givenRoot,
      folders: { ...named, trash: trash.folder, ...(clone_links && { cloneLinks: clone_links.folder }) },
      guide: checked.guide,
      audiences: checked.audiences,
      areas: found.areas,
      clones: clones.places,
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
