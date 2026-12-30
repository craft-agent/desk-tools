import { join, posix } from "node:path"
import { ToolError } from "../errors"
import { nameKey } from "../layout/names"
import { guideState } from "../layout/guide"
import type { CallDescription, ToolContext } from "../tool"
import { requireAccess, trashTaker } from "../writes/checks"
import { isReadable } from "../writes/prompt"
import { describeEnsure } from "./ensure-prompt"
import { projectsNamed } from "./find"
import { recordOf } from "./known"
import { spokenKey } from "./names"
import { givenFields, recordToWrite, requireFields, type NewProjectRecord, type RecordFields } from "./new-record"
import { lookOnDesk, projectPlace, type PlaceArgs, type ProjectPlace } from "./place"
import { cannotMake } from "./write"

export type EnsureArgs = PlaceArgs & RecordFields & { shared_name?: boolean }

/** A call that may run, with everything that it found and will do. */
export type EnsurePlan = {
  place: ProjectPlace
  /** Whether the call makes the project's folder. */
  making: boolean
  /** The required folders that are not there, by their names in the project. */
  missing: readonly string[]
  record?: NewProjectRecord
  guideMissing: boolean
  description: CallDescription
}

/** The projects that have a name which the call brings, by name; none that the caller does not see is asked. */
function sharedNames(
  { known, name, folder, project }: ProjectPlace,
  { names = [], no_folder }: EnsureArgs,
  record: NewProjectRecord | undefined,
) {
  const held = new Set((project && recordOf(project)?.names)?.map(spokenKey))
  if (folder) held.add(spokenKey(folder.name))
  const isNewName = !folder && (!no_folder || (record !== undefined && !project))
  const brought = [...(isNewName ? [name] : []), ...names.filter((given) => !held.has(spokenKey(given)))]
  const once = new Map(brought.map((given) => [spokenKey(given), given]))
  return [...once.values()].flatMap((given) => {
    const others = projectsNamed(known.projects, given).filter((other) => other !== project)
    return others.length > 0 ? [{ name: given, projects: others.map(({ path }) => path) }] : []
  })
}

function sharedError(shared: ReturnType<typeof sharedNames>): ToolError {
  const told = shared.map(({ name, projects }) => `"${name}" is a name of ${projects.join(", ")} already.`)
  const message = `${told.join(" ")} Choose another, or say shared_name: true where the person wants both to have it.`
  const projects = [...new Set(shared.flatMap((one) => one.projects))]
  return new ToolError("invalid_argument", message, { details: { reason: "shared_name", names: shared, projects } })
}

/**
 * The kept folders that a form requires of a project, as they are kept, which
 * leaves the guide aside; a free form is held against nothing.
 */
function requiredFolders({ form }: ProjectPlace): string[] {
  if (form.free) return []
  const required = new Set(form.required.map(nameKey))
  return form.kept.filter((name) => required.has(nameKey(name)))
}

async function missingFolders(place: ProjectPlace): Promise<string[]> {
  const required = requiredFolders(place)
  const { folder } = place
  if (folder === undefined) return required
  const missing: string[] = []
  for (const name of required) {
    if ((await lookOnDesk(join(folder.dir, name), `${folder.path}/${name}`)) === undefined) missing.push(name)
  }
  return missing
}

async function isGuideMissing({ desk, form, folder }: ProjectPlace, signal?: AbortSignal): Promise<boolean> {
  const guide = nameKey(desk.layout.guide)
  if (form.free || !form.required.some((name) => nameKey(name) === guide)) return false
  return folder === undefined || (await guideState(desk, folder.dir, signal)) === "none"
}

/** The folders of records that are not there, from the desk's root. */
async function missingRecordFolders({ desk }: ProjectPlace, { file }: NewProjectRecord): Promise<string[]> {
  const inArea = posix.dirname(file)
  const missing: string[] = []
  for (const path of [posix.dirname(inArea), inArea]) {
    if ((await lookOnDesk(join(desk.layout.root, path), path)) === undefined) missing.push(path)
  }
  return missing
}

/** Fails where the system would not let a folder that the call changes be written, so that nobody is asked about it. */
async function requireMakeable({ desk, path, area, folder }: ProjectPlace, plan: Omit<EnsurePlan, "place">) {
  const changed: string[] = []
  if (plan.making) changed.push(area.path)
  else if (plan.missing.length > 0) changed.push(folder!.dir)
  if (plan.record) {
    const { home, file } = plan.record
    const { root } = desk.layout
    for (const at of [join(root, posix.dirname(file)), home.at, root]) {
      if ((await lookOnDesk(at, path)) === undefined) continue
      changed.push(at)
      break
    }
    if ((await lookOnDesk(home.at, home.path)) !== undefined) changed.push((await trashTaker(home)).at)
  }
  for (const at of changed) {
    await requireAccess(at, path).catch((error: unknown) => {
      throw error instanceof ToolError && error.details?.reason === "not_writable" ? cannotMake(path, error) : error
    })
  }
}

/**
 * What a call finds and will do, refused where it cannot run. The gate, the
 * description and the run all come through here, so each refuses alike.
 */
export async function ensurePlan(args: EnsureArgs, ctx: ToolContext, initCommand: string): Promise<EnsurePlan> {
  const place = await projectPlace(args, ctx, initCommand)
  const fields = givenFields(args)
  requireFields(fields)
  const record = await recordToWrite(place, fields, args.no_folder === true, ctx.signal)
  const shared = sharedNames(place, args, record)
  if (shared.length > 0 && !args.shared_name) throw sharedError(shared)

  const { path, folder, audience, area } = place
  const making = !folder && !args.no_folder
  const missing = args.no_folder ? [] : await missingFolders(place)
  const guideMissing = !args.no_folder && (await isGuideMissing(place, ctx.signal))
  const folders = [
    ...(making ? [path] : []),
    ...missing.map((name) => `${path}/${name}`),
    ...(record ? await missingRecordFolders(place, record) : []),
  ]
  const description = describeEnsure({
    path,
    audience,
    making,
    completing: missing.length > 0,
    folders,
    record,
    shared: [...new Set(shared.flatMap(({ projects }) => projects))],
    found: [area.id ?? null, folder?.id ?? null, place.project?.record?.file ?? null],
  })
  const plan = { making, missing, record, guideMissing, description }
  await requireMakeable(place, plan)
  if (record && !isReadable(description, ctx.options)) {
    const message = `The record of "${path}" is longer than a person can read in the prompt. Give a shorter summary, fewer names or fewer links.`
    throw new ToolError("invalid_argument", message, { details: { reason: "too_many" } })
  }
  return { place, ...plan }
}
