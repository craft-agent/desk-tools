import { join, posix } from "node:path"
import { ToolError } from "../errors"
import { noPermission } from "../items/places"
import { isSystemFile } from "../items/walk"
import type { Audience } from "../layout/audience"
import type { ProjectForm } from "../layout/check"
import { openDesk, type Desk, type Project } from "../layout/desk"
import { isDenied, type LayoutArea } from "../layout/folders"
import { isDotName, isPlainName, nameKey } from "../layout/names"
import { layoutCommand } from "../layout/refusal"
import { realDisk } from "../moves/disk"
import { lookAt, type Look } from "../moves/identity"
import type { ToolContext } from "../tool"
import { knownProjects, type KnownProject, type KnownProjects } from "./known"
import { notARecordsFolder } from "./write"

/** Which project a call means; `no_folder` says that it has none on the desk. */
export type PlaceArgs = { area: string; name: string; no_folder?: boolean }

/** The project that a call means, there or not, for a caller that may make it. */
export type ProjectPlace = {
  desk: Desk
  known: KnownProjects
  area: LayoutArea
  /** The command that brings the desk up to its layout, as a person types it. */
  command: string
  /** That of its folder, as it is or is to be. */
  name: string
  /** From the desk's root, also where there is no folder. */
  path: string
  audience: Audience
  form: ProjectForm
  /** Its folder, where it is there. */
  folder?: Project
  /** What is known of it already, by its folder or by its record. */
  project?: KnownProject
}

export function invalid(message: string, reason?: string): ToolError {
  return new ToolError("invalid_argument", message, reason === undefined ? {} : { details: { reason } })
}

/** The area that a call names, among those that the caller sees as a whole, with its folder there. */
function openArea({ layout, sight }: Desk, given: string, command: string): LayoutArea {
  const open = layout.areas.filter((area) => sight.area(area))
  const area = open.find((candidate) => nameKey(candidate.name) === nameKey(given))
  if (area === undefined) {
    const areas = open.map(({ name }) => name)
    const those = areas.length > 0 ? ` Open are: ${areas.join(", ")}.` : ""
    throw new ToolError("not_found", `There is no area "${given}" that is open to this caller.${those}`, {
      details: { reason: "unknown_area", areas },
    })
  }
  if (!area.there) throw invalid(`"${area.name}" has no folder yet. A person makes it with \`${command}\`.`)
  return area
}

function requireProjectName({ layout }: Desk, name: string): void {
  if (nameKey(name) === nameKey(layout.guide)) {
    throw invalid(`"${name}" is no name for a project: it is that of the file with the instructions of an area.`)
  }
  if (isPlainName(name) && !isDotName(name) && !isSystemFile(name, true)) return
  throw invalid(
    `"${name}" is no name for a project: give the name of one folder, with no "/" and no control character, no space at either end and no dot in front, of at most 255 bytes, and none that the system uses for files of its own.`,
  )
}

/** What lies at a place of the desk that the caller may look at; `path` names it. */
export async function lookOnDesk(at: string, path: string): Promise<Look | undefined> {
  try {
    return await lookAt(realDisk, at)
  } catch (error) {
    throw isDenied(error) ? noPermission(path) : error
  }
}

/**
 * Fails where the folders of records that lead to `file` cannot be read, since
 * what they hold is then not known. Where the layout names none, there is none.
 */
export async function requireRecords({ desk, known }: Pick<ProjectPlace, "desk" | "known">, file: string | undefined) {
  if (file === undefined) return
  const inArea = posix.dirname(file)
  for (const path of [posix.dirname(inArea), inArea]) {
    const look = await lookOnDesk(join(desk.layout.root, path), path)
    if (look !== undefined && look.kind !== "folder") throw notARecordsFolder(path)
    if (known.unread.includes(path)) throw noPermission(path)
  }
}

/** The project without a folder that a name means by its record: the one spelled so, else the only one. */
function withoutFolderNamed({ projects }: KnownProjects, area: LayoutArea, name: string): KnownProject | undefined {
  const meant = projects.filter(
    (project) => project.area === area.name && !project.folder && nameKey(project.name) === nameKey(name),
  )
  return meant.find((project) => project.name === name) ?? (meant.length === 1 ? meant[0] : undefined)
}

/**
 * The place of a project that has no folder of this name: refused alike for
 * every reason for which the name is not free. One that the layout has an entry
 * for is called as that entry spells it, which keeps the entry's mark on a
 * volume that tells two spellings apart.
 */
async function freePlace(
  opened: Pick<ProjectPlace, "desk" | "known" | "area" | "command">,
  { name, no_folder }: PlaceArgs,
): Promise<ProjectPlace> {
  const { known, area } = opened
  const entry = area.withoutFolder.get(nameKey(name))
  const recorded = withoutFolderNamed(known, area, name)
  const spelled = entry?.name ?? (no_folder ? recorded?.name : undefined) ?? name
  await requireRecords(opened, known.recordFileFor(area, spelled))
  const path = `${area.name}/${spelled}`
  if (known.isWithheld(area, name) || (await lookOnDesk(join(area.path, spelled), path)) !== undefined) {
    throw invalid(
      `"${area.name}/${name}" cannot be made: the name is not free. Choose another, or ask the person.`,
      "not_free",
    )
  }
  const { audience, form } = entry ?? area
  return { ...opened, name: spelled, path, audience, form, project: recorded }
}

function requireShownWithoutFolder({ known, area, name, folder, path }: ProjectPlace): void {
  if (folder !== undefined) throw invalid(`"${path}" has a folder on the desk, so leave no_folder out.`)
  if (known.projectOf(area, name) !== undefined) return
  throw invalid(
    `In "${area.name}" a record without a folder is shown to this caller only where the layout has an entry for its project. A person adds { "name": ${JSON.stringify(name)}, "folder": "none" } there first.`,
    "needs_entry",
  )
}

/**
 * The project that a call means, refused for an area that is not open to the
 * caller, a name that is none or is not free, and a `no_folder` that cannot
 * hold. Nothing on the desk is listed before the area and the name are judged.
 */
export async function projectPlace(args: PlaceArgs, ctx: ToolContext, initCommand: string): Promise<ProjectPlace> {
  const desk = await openDesk(ctx, initCommand)
  const command = layoutCommand(initCommand, String(ctx.options?.layout_file))
  const area = openArea(desk, args.area, command)
  requireProjectName(desk, args.name)
  const known = await knownProjects(desk, ctx.signal)
  if (known.areas.some((entry) => entry.area === area && entry.unreadable)) throw noPermission(area.name)
  const opened = { desk, known, area, command }
  const folder = known.projectOf(area, args.name)?.folder
  let place: ProjectPlace
  if (folder === undefined) {
    place = await freePlace(opened, args)
  } else {
    const { name, path, audience, form } = folder
    const project = known.projects.find((candidate) => candidate.folder === folder)
    place = { ...opened, name, path, audience, form, folder, project }
  }
  if (args.no_folder) requireShownWithoutFolder(place)
  return place
}
