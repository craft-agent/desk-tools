import { posix } from "node:path"
import { ToolError, type ErrorDetails } from "../errors"
import { readItemPath } from "../items/places"
import { isSystemFile } from "../items/walk"
import type { Desk, Project } from "../layout/desk"
import { isReadableName, MAX_NAME_BYTES } from "../layout/names"
import type { TrashHome } from "../trash/places"
import type { Destination, WayBelow } from "../writes/destination"
import { keptWay } from "../writes/reach"

/** A path that something may be kept at, as far as its spelling, the layout and the caller's settings tell. */
export type KeptPlace = { project: Project; destination: Destination }

/** The refusal of a `to` that nothing is put at. */
export function outOfReach(message: string, details: ErrorDetails = {}): ToolError {
  return new ToolError("forbidden", message, { details: { reason: "out_of_reach", ...details } })
}

/** Refuses a new name of the path `to` that would not read as what it is. */
function requireReadableName(to: string, name: string): void {
  if (isReadableName(name)) return
  const message = `"${to}" holds a name that cannot be given: with a space around it, a control character or more than ${MAX_NAME_BYTES} bytes. Choose another.`
  throw new ToolError("invalid_argument", message)
}

/**
 * The destination of the path `to` by its way below a home, refused where the
 * item could not be given its name.
 */
export function destinationBelow(
  { path, at, id }: Pick<TrashHome, "path" | "at" | "id">,
  way: WayBelow,
  to: string,
): Destination {
  const name = way.names.at(-1)!
  if (isSystemFile(name, true)) {
    throw outOfReach(
      `"${to}" has a name that the system gives to files of its own, which no list shows. Choose another.`,
    )
  }
  requireReadableName(to, name)
  return {
    ...way,
    path: posix.join(path, ...way.names),
    base: at,
    baseId: id,
    requireNewName: (folder: string) => requireReadableName(to, folder),
  }
}

/**
 * Reads the path that an item is to get: something below a kept folder of a
 * project that the caller sees, told without a look at anything that lies there.
 */
export async function keptAt(desk: Desk, to: string, signal?: AbortSignal): Promise<KeptPlace> {
  const { parts, project } = await readItemPath(desk, to, signal)
  if (project === undefined) {
    throw outOfReach(
      `"${to}" is out of reach. Give the path that the item gets, its name included: a project, one of its kept folders and what comes below.`,
    )
  }
  const { kept } = project.form
  if (kept.length === 0) {
    throw outOfReach(
      `"${to}" is out of reach: the layout names no folder of "${project.path}" whose files are kept. Ask the person to name one there.`,
    )
  }
  const way = keptWay(project, parts.slice(2))
  if (way === undefined) {
    throw outOfReach(
      `"${to}" is out of reach. In "${project.path}" files are kept below: ${kept.join(", ")}. Give the path that the item gets there, its name included.`,
      { kept: [...kept] },
    )
  }
  const home = { path: project.path, at: project.dir, id: project.id }
  return { project, destination: destinationBelow(home, way, to) }
}
