import { join } from "node:path"
import { ToolError } from "../errors"
import type { ToolOptionValue, ToolOptions } from "../tool"
import { AUDIENCES, DEFAULT_AUDIENCE, withinClearance, type Audience } from "./audience"
import { folderAt, type LayoutArea } from "./folders"
import type { Layout } from "./load"
import { isDotName, isPlainName, nameKey } from "./names"

/** What one caller may see of a desk, from the layout's marks and the caller's own settings. */
export type Sight = {
  /** Whether the caller sees the drafts at the root. */
  drafts: boolean
  inbox: boolean
  /** Whether the clearance takes in what is restricted, which `open_places` does not change. */
  restricted: boolean
  /** Whether the clearance takes an audience in, and with it every place of that audience and of each wider one. */
  within(audience: Audience): boolean
  /** The area as a whole: its own audience is within the clearance, or the area is open. */
  area(area: LayoutArea): boolean
  /** Within the clearance, or the area or the project is open; a project without a folder has no `id`. */
  project(area: LayoutArea, id: string | undefined, audience: Audience): boolean
}

/** What `open_places` opens beyond the clearance: areas by their names, projects by `folderId`. */
type Opened = { areas: Set<string>; projects: Set<string>; inbox: boolean; drafts: boolean }

function readClearance(value: ToolOptionValue | undefined): Audience {
  if (value === undefined) return DEFAULT_AUDIENCE
  const clearance = AUDIENCES.find((audience) => audience === value)
  if (clearance !== undefined) return clearance
  const known = `${AUDIENCES.slice(0, -1).join(", ")} and ${AUDIENCES.at(-1)}`
  throw new ToolError("invalid_argument", `The setting clearance is "${String(value)}", which is none of ${known}.`)
}

function readPlaces(value: ToolOptionValue | undefined): readonly string[] {
  if (value === undefined) return []
  if (typeof value === "object") return value
  throw new ToolError("internal_error", "The call holds no list in open_places; the entry point sets it.")
}

/** The id of the folder that a name stands for in an area, if it could be a project's and a folder is there. */
async function projectId(area: LayoutArea, name: string): Promise<string | undefined> {
  return isPlainName(name) && !isDotName(name) ? folderAt(join(area.path, name)) : undefined
}

/** Opens what one item of `open_places` names; false when the desk has no such place. */
async function openPlace(place: string, layout: Layout, opened: Opened): Promise<boolean> {
  const [first = "", second, ...rest] = place.split("/")
  if (rest.length > 0) return false
  const key = nameKey(first)
  const area = layout.areas.find((candidate) => nameKey(candidate.name) === key)
  if (second === undefined) {
    if (area !== undefined) opened.areas.add(area.name)
    else if (key === nameKey(layout.folders.inbox)) opened.inbox = true
    else if (key === nameKey(layout.folders.drafts)) opened.drafts = true
    else return false
    return true
  }
  const id = area === undefined ? undefined : await projectId(area, second)
  if (id === undefined) return false
  opened.projects.add(id)
  return true
}

/**
 * Reads the caller's `clearance` and `open_places` against a layout. A value
 * that says nothing about this desk refuses the call, since a misspelt one
 * would look like something that is still closed.
 */
export async function readSight(options: ToolOptions | undefined, layout: Layout): Promise<Sight> {
  const clearance = readClearance(options?.clearance)
  const opened: Opened = { areas: new Set(), projects: new Set(), inbox: false, drafts: false }
  for (const place of readPlaces(options?.open_places)) {
    if (!(await openPlace(place, layout, opened))) {
      throw new ToolError(
        "invalid_argument",
        `The setting open_places lists "${place}", which is no area, project, inbox or drafts folder of this desk.`,
      )
    }
  }
  const sees = (audience: Audience) => withinClearance(audience, clearance)
  return {
    drafts: opened.drafts || sees(layout.audiences.drafts),
    inbox: opened.inbox || sees(layout.audiences.inbox),
    restricted: sees("restricted"),
    within: sees,
    area: (area) => opened.areas.has(area.name) || sees(area.audience),
    project: (area, id, audience) =>
      sees(audience) || opened.areas.has(area.name) || (id !== undefined && opened.projects.has(id)),
  }
}
