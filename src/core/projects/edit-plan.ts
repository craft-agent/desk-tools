import { dirname, join } from "node:path"
import { ToolError } from "../errors"
import { deskChanged, openDesk, type Desk } from "../layout/desk"
import type { LinksArgs } from "../links/order"
import type { Item } from "../moves/move"
import { changedFields, RECORD_INDENT } from "../records/changes"
import { keptJson } from "../records/kept-json"
import { addedNames } from "../records/name-changes"
import { spokenKey } from "../records/names"
import { invalid, requireWithinLimit, unholdableError } from "../records/refusals"
import { recordsHome, type TrashHome } from "../trash/places"
import type { CallDescription, ToolContext } from "../tool"
import { trashTaker } from "../writes/checks"
import { identityOf, isReadable } from "../writes/prompt"
import { requireNewValues, requireOldValues, requireSense, requireTakenOut } from "./edit-checks"
import type { EditArgs } from "./edit-checks"
import { describeEdit } from "./edit-prompt"
import { EDIT_FIELDS, editedRecord, projectLines, type EditField } from "./edit-record"
import { findKnownProject } from "./find"
import { knownProjects, type KnownProject, type KnownProjects } from "./known"
import { lookOnDesk, requireRecords, requireWritable } from "./on-desk"
import {
  entryKey,
  judgeRecord,
  namesRepository,
  readRecordSource,
  writtenEntry,
  type ProjectRecord,
  type RepositoryEntry,
} from "./record"
import { brokenRecordError, sharedError, sharedNames } from "./refusals"
import { pathsNamingAlike } from "./repositories"

/** A call that may run, with everything that it found and will do. */
export type EditPlan = {
  root: string
  /** As it is to be. */
  project: KnownProject
  changed: EditField[]
  home: TrashHome
  /** The record's file, from the desk's root. */
  file: string
  /** The record as it was found. */
  over: Item
  /** What is to be written. */
  text: string
  /** Set where the call changes repositories and the layout keeps links: what to order after it. */
  linking?: LinksArgs
  description: CallDescription
}

/** The record of a project with the text that a change is worked out from, refused where there is none or a broken one. */
export async function recordToChange(desk: Desk, known: KnownProjects, project: KnownProject, signal?: AbortSignal) {
  const area = desk.layout.areas.find((candidate) => candidate.name === project.area)!
  await requireRecords({ desk, known }, project.record?.file ?? known.recordFileFor(area, project.name))
  if (project.record === undefined) {
    const message = `"${project.path}" has no record. Make one with desk_project_ensure.`
    throw new ToolError("not_found", message, { details: { reason: "no_record" } })
  }
  const { file } = project.record
  const at = join(desk.layout.root, file)
  // Looked at before it is read, so that a change in between is met as one when the file is replaced.
  const found = await lookOnDesk(at, file)
  const source = await readRecordSource(at, signal)
  if (found === undefined || source.state === "missing") throw deskChanged()
  if (source.state === "broken") throw brokenRecordError(project.path, file, source.problems)
  return { file, over: { at, found }, text: source.text, record: source.record }
}

/** What a call makes of a record's text, refused where that would be no record. */
function changedText(held: string, args: EditArgs) {
  const { value, write } = keptJson(held)
  const edited = editedRecord(value, args)
  const text = `${write(edited, RECORD_INDENT)}\n`
  const changed = changedFields(value, edited, EDIT_FIELDS)
  // A text that is not written may be any size, such as a compact record that this form would make too large.
  if (changed.length > 0) requireWithinLimit(text)
  const reading = judgeRecord(text, JSON.parse(text))
  if (reading.state === "broken") throw unholdableError(reading.problems)
  return { text, record: reading.record, changed, lines: projectLines(value, edited, changed, write) }
}

/** The entries that are in one of two records and not in the other, whatever the order and the case. */
function changedEntries(before: ProjectRecord, after: ProjectRecord): RepositoryEntry[] {
  const keyOf = (entry: RepositoryEntry) => entryKey(writtenEntry(entry))
  const onlyIn = (record: ProjectRecord, other: ProjectRecord) => {
    const held = new Set(other.repositories.map(keyOf))
    return record.repositories.filter((entry) => !held.has(keyOf(entry)))
  }
  return [...onlyIn(before, after), ...onlyIn(after, before)]
}

/** What a change of a record has put in order after it, where it changes repositories and links are kept. */
function linkingAfter(
  { layout }: Desk,
  { path }: KnownProject,
  changed: readonly EditField[],
  before: ProjectRecord,
  after: ProjectRecord,
): LinksArgs | undefined {
  if (layout.folders.cloneLinks === undefined || !changed.includes("repositories")) return undefined
  const emptied = namesRepository(before) && !namesRepository(after)
  return { after: { project: path, entries: changedEntries(before, after), emptied } }
}

/** The names that the call gives and that the project does not go by yet. */
function broughtNames({ name }: KnownProject, { names }: ProjectRecord, args: EditArgs): string[] {
  const held = new Set([name, ...names].map(spokenKey))
  return addedNames(args).filter((given) => !held.has(spokenKey(given)))
}

/**
 * What a call finds and will do, refused where it cannot run. The gate, the
 * description and the run all come through here, so each refuses alike.
 */
export async function editPlan(args: EditArgs, ctx: ToolContext, initCommand: string): Promise<EditPlan> {
  const desk = await openDesk(ctx, initCommand)
  const known = await knownProjects(desk, ctx.signal)
  const project = findKnownProject(known, args.project)
  const { path, audience } = project
  const held = await recordToChange(desk, known, project, ctx.signal)

  requireSense(args)
  requireOldValues(args, held.record)
  requireTakenOut(args, held.record)
  requireNewValues(args, held.record)
  const next = changedText(held.text, args)
  if (next.changed.length === 0) throw invalid(`The record of "${path}" says that already.`, "no_change")
  const shared = sharedNames(known.projects, broughtNames(project, held.record, args), project)
  if (shared.length > 0 && !args.shared_name) throw sharedError(shared)

  const { file, over } = held
  const home = (await recordsHome(desk, ctx.signal))!
  await requireWritable([dirname(over.at), (await trashTaker(home)).at], path)
  const alike = pathsNamingAlike(known.projects, args.add_repositories)
  const linking = linkingAfter(desk, project, next.changed, held.record, next.record)
  const description = describeEdit({
    path,
    audience,
    mainName: held.record.names[0],
    changed: next.changed,
    changes: next.lines,
    shared: [...new Set([...shared.flatMap(({ projects }) => projects), ...alike])],
    found: [file, held.text, ...identityOf(over.found), next.text],
    linking: linking !== undefined,
  })
  if (!isReadable(description, ctx.options)) {
    const message = `The changes to the record of "${path}" are longer than a person can read in the prompt. Change less in one call, or a person changes the record with their own tools.`
    throw new ToolError("invalid_argument", message, { details: { reason: "too_many" } })
  }
  return {
    root: desk.layout.root,
    project: { ...project, record: { file, reading: { state: "there", record: next.record } } },
    changed: next.changed,
    home,
    file,
    over,
    text: next.text,
    ...(linking && { linking }),
    description,
  }
}
