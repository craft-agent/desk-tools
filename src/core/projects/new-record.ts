import { join, posix } from "node:path"
import { MAX_NAME_BYTES } from "../layout/names"
import { RECORD_INDENT, sameSet } from "../records/changes"
import { spokenKey } from "../records/names"
import { RECORD_VERSION, valueProblems } from "../records/read"
import { invalid, unholdableError } from "../records/refusals"
import { recordsHome, type TrashHome } from "../trash/places"
import { lookOnDesk, requireRecords } from "./on-desk"
import type { ProjectPlace } from "./place"
import { entryKey, recordSchema, writtenEntry, writtenText, type ProjectRecord } from "./record"
import { brokenRecordError } from "./refusals"

const FIELD_KEYS = ["names", "summary", "status", "organization", "links", "repositories"] as const

/** What a call gives for a record, its repositories by the texts that it gives. */
export type RecordFields = Partial<
  Omit<Pick<ProjectRecord, (typeof FIELD_KEYS)[number]>, "repositories"> & { repositories: readonly string[] }
>

/** A record that a call writes: where, what, and the home of the records. */
export type NewProjectRecord = { home: TrashHome; file: string; text: string }

export function givenFields(args: RecordFields): RecordFields {
  return Object.fromEntries(FIELD_KEYS.flatMap((key) => (args[key] === undefined ? [] : [[key, args[key]]])))
}

/** Refuses what a record cannot hold, naming each argument as a broken record names its keys. */
export function requireFields(fields: RecordFields): void {
  const problems = valueProblems({ version: RECORD_VERSION, ...fields }, recordSchema)
  if (problems.length > 0) throw unholdableError(problems)
}

/** The record's file as it is written, its keys in the order of the format's page. */
function recordText({ names, summary, status, organization, links, repositories }: RecordFields): string {
  const record = {
    version: RECORD_VERSION,
    names,
    summary,
    status: status === "ended" ? status : undefined,
    organization,
    links: links?.map(({ url, title }) => ({ url, title })),
    repositories: repositories?.map(writtenText),
  }
  return `${JSON.stringify(record, null, RECORD_INDENT)}\n`
}

const linkKey = ({ url, title }: ProjectRecord["links"][number]) => JSON.stringify([url, title ?? null])

/** Whether a record says already what each field that is given says. */
function saysAll(fields: RecordFields, record: ProjectRecord): boolean {
  const { names, summary, status, organization, links, repositories } = fields
  return (
    (names === undefined || sameSet(names.map(spokenKey), record.names.map(spokenKey))) &&
    (summary === undefined || summary === record.summary) &&
    (status === undefined || status === record.status) &&
    (organization === undefined || organization === record.organization) &&
    (links === undefined || sameSet(links.map(linkKey), record.links.map(linkKey))) &&
    (repositories === undefined ||
      sameSet(
        repositories.map((text) => entryKey(writtenText(text))),
        record.repositories.map((entry) => entryKey(writtenEntry(entry))),
      ))
  )
}

/** Refuses a record that is there, unless it says what the call gives, and one that is broken. */
function requireNoChange({ project, path }: ProjectPlace, fields: RecordFields): void {
  const held = project?.record
  if (held === undefined) return
  const { file, reading } = held
  if (reading.state === "broken") throw brokenRecordError(path, file, reading.problems)
  if (saysAll(fields, reading.record)) return
  throw invalid(`"${path}" has a record already. Change it with desk_project_edit.`, "recorded")
}

/**
 * The record that a call writes, or `undefined` where it writes none: it gives
 * no field and the project has a folder, or the record there says it all.
 */
export async function recordToWrite(
  place: ProjectPlace,
  fields: RecordFields,
  noFolder: boolean,
  signal?: AbortSignal,
): Promise<NewProjectRecord | undefined> {
  if (Object.keys(fields).length === 0 && !noFolder) return undefined
  const { desk, known, area, name, path, project, command } = place
  const home = await recordsHome(desk, signal)
  if (home === undefined) {
    throw invalid(
      `The layout names no folder for records, so nothing can be recorded of a project. A person adds one, such as "records": { "folder": "<name>" }, and runs \`${command}\`.`,
      "no_records",
    )
  }
  const file = known.recordFileFor(area, name)!
  await requireRecords(place, file)
  requireNoChange(place, fields)
  if (project?.record !== undefined) return undefined
  if (Buffer.byteLength(posix.basename(file)) > MAX_NAME_BYTES) {
    throw invalid(`The name of "${path}" is too long for a record, whose file is called after it.`)
  }
  if ((await lookOnDesk(join(desk.layout.root, file), posix.dirname(file))) !== undefined) {
    throw invalid(
      `"${file}" is taken by something that is no record of "${path}". A person moves it away first.`,
      "taken",
    )
  }
  return { home, file, text: recordText(fields) }
}
