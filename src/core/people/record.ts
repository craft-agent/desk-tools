import { z } from "zod"
import { isRecord } from "../describe"
import { isDotName, isPlainName } from "../layout/names"
import type { RecordProblem } from "../records/problems"
import {
  judgeRecord,
  readRecordSource,
  RECORD_VERSION,
  unknownKeys,
  type Reading,
  type RecordFormat,
  type Source,
} from "../records/read"
import { checkedText, nameSchema, textFault } from "../records/text"
import { withoutSecondFaults } from "../schema-issues"

const MAX_NAMES = 20

const MAX_SERVICES = 30

const MAX_HANDLES = 10

const MAX_HANDLE_CHARACTERS = 200

const MAX_NOTES = 50

const MAX_NOTE_CHARACTERS = 500

const MAX_PROJECTS = 50

const MAX_ROLES = 10

const SERVICE_NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/

/** A language, a script and a region, the last two as they are needed. */
const LANGUAGE_FORM = /^[a-z]{2,3}(-[a-z]{4})?(-([a-z]{2}|[0-9]{3}))?$/i

const HANDLES_KEY = "handles."

function isLanguageTag(value: string): boolean {
  try {
    return LANGUAGE_FORM.test(value) && Intl.getCanonicalLocales(value).length > 0
  } catch {
    return false
  }
}

function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: value })
    return true
  } catch {
    return false
  }
}

function projectPathFault(value: string): string | undefined {
  const fault = textFault(value, Number.POSITIVE_INFINITY)
  if (fault !== undefined) return fault
  const [area, project, ...rest] = value.split("/")
  const isPath =
    rest.length === 0 && project !== undefined && isPlainName(area!) && isPlainName(project) && !isDotName(project)
  return isPath ? undefined : "It is no path of an area and a project"
}

const handleListSchema = z
  .array(checkedText((value) => textFault(value, MAX_HANDLE_CHARACTERS)))
  .max(MAX_HANDLES, `It holds more than ${MAX_HANDLES} handles`)

/**
 * Judged by hand: a record schema passes over a key such as `__proto__`
 * without a word, and names a key that is no service in its place, where
 * somebody can have written a handle.
 */
const handlesSchema = z.custom<Record<string, string[]>>().superRefine((handles: unknown, context) => {
  const refuse = (message: string, path: PropertyKey[] = []) => context.addIssue({ code: "custom", message, path })
  if (!isRecord(handles)) return refuse("It is no object with the handles of each service")
  const services = Object.entries(handles)
  if (services.length > MAX_SERVICES) refuse(`It holds more than ${MAX_SERVICES} services`)
  for (const [service, list] of services) {
    if (!SERVICE_NAME.test(service)) {
      refuse("A service has a name of lowercase letters, digits and single hyphens")
      continue
    }
    for (const { message, path } of withoutSecondFaults(handleListSchema.safeParse(list).error?.issues ?? [])) {
      refuse(message, [service, ...path])
    }
  }
})

export const personProjectSchema = z.object({
  project: checkedText(projectPathFault),
  roles: z.array(nameSchema).max(MAX_ROLES, `It holds more than ${MAX_ROLES} roles`).optional(),
  note: checkedText((value) => textFault(value, MAX_NOTE_CHARACTERS)).optional(),
})

/** The shape of a record. A key that is not here breaks nothing. */
export const personSchema = z.object({
  /** For a person's editor; nothing reads it. */
  $schema: z.string().optional(),
  version: z.literal(RECORD_VERSION),
  names: z.array(nameSchema).min(1, "It holds no name").max(MAX_NAMES, `It holds more than ${MAX_NAMES} names`),
  self: z.literal(true).optional(),
  handles: handlesSchema.optional(),
  languages: z
    .array(checkedText((value) => (isLanguageTag(value) ? undefined : "It is no language tag such as ja or pt-BR")))
    .optional(),
  time_zone: checkedText((value) =>
    isTimeZone(value) ? undefined : "It is no time zone such as Asia/Tokyo",
  ).optional(),
  notes: z
    .array(checkedText((value) => textFault(value, MAX_NOTE_CHARACTERS)))
    .max(MAX_NOTES, `It holds more than ${MAX_NOTES} notes`)
    .optional(),
  projects: z.array(personProjectSchema).max(MAX_PROJECTS, `It holds more than ${MAX_PROJECTS} projects`).optional(),
})

/** What a call gives for a record, held against its shape before a project of it is looked up by the name given. */
export const givenPersonSchema = personSchema.extend({
  projects: z
    .array(personProjectSchema.extend({ project: z.string() }))
    .max(MAX_PROJECTS, `It holds more than ${MAX_PROJECTS} projects`)
    .optional(),
})

export type PersonProject = {
  project: string
  roles: readonly string[]
  note?: string
  /** The keys of the entry that the format does not know. */
  otherKeys: readonly string[]
}

export type PersonRecord = {
  /** At least one; the first is the one to use in a text. */
  names: readonly string[]
  self: boolean
  /** As the file gives them, by their service. */
  handles: Readonly<Record<string, readonly string[]>>
  languages: readonly string[]
  timeZone?: string
  notes: readonly string[]
  projects: readonly PersonProject[]
  /** The keys at the top of the file that the format does not know; those of a project are the project's own. */
  otherKeys: readonly string[]
}

type PersonReading = Reading<PersonRecord>

type Broken = Extract<PersonReading, { state: "broken" }>

function recordOf(data: z.output<typeof personSchema>, value: unknown): PersonRecord {
  const { names, self = false, handles = {}, languages = [], time_zone, notes = [], projects = [] } = data
  // The entries as the file gives them, which hold the keys that the schema leaves out.
  const entries = isRecord(value) && Array.isArray(value.projects) ? value.projects : []
  return {
    names,
    self,
    handles,
    languages,
    ...(time_zone !== undefined && { timeZone: time_zone }),
    notes,
    projects: projects.map(({ project, roles = [], note }, at) => ({
      project,
      roles,
      ...(note !== undefined && { note }),
      otherKeys: unknownKeys(entries[at], personProjectSchema.shape, []),
    })),
    otherKeys: unknownKeys(value, personSchema.shape, []),
  }
}

const FORMAT: RecordFormat<typeof personSchema, PersonRecord> = { schema: personSchema, recordOf }

/**
 * A problem without what can hold a handle: the words of the file that a
 * parser quotes, and a key below `handles` that is no name of a service.
 */
function withoutHandles(problem: RecordProblem): RecordProblem {
  const { kind, where } = problem
  if (kind === "not_json") return { ...problem, detail: "It is not valid JSON." }
  const isBelow = where.startsWith(HANDLES_KEY) || where.startsWith("handles[")
  if (kind !== "same_key" || !isBelow || SERVICE_NAME.test(where.slice(HANDLES_KEY.length))) return problem
  return { kind, where: "handles", detail: "A key is given twice in one object; only the last would count." }
}

/** A reading whose problems quote nothing that can hold a handle. */
function withoutQuotedHandles<R extends { state: string }>(reading: R | Broken): R | Broken {
  if (reading.state !== "broken") return reading
  return { state: "broken", problems: (reading as Broken).problems.map(withoutHandles) }
}

/** What a reader takes a record's text for. */
export function judgePerson(text: string): PersonReading {
  return withoutQuotedHandles(judgeRecord(text, JSON.parse(text), FORMAT))
}

/** Reads the record of a person as `readPersonFile` does, with its text where it is valid. */
export async function readPersonSource(
  file: string,
  signal?: AbortSignal,
): Promise<Source<PersonRecord> | { state: "missing" }> {
  return withoutQuotedHandles(await readRecordSource(file, FORMAT, signal))
}

/**
 * Reads the record of a person; a link is not followed. It throws for a
 * cancellation alone, since nothing in a file may stop a call.
 */
export async function readPersonFile(
  file: string,
  signal?: AbortSignal,
): Promise<PersonReading | { state: "missing" }> {
  const source = await readPersonSource(file, signal)
  return source.state === "there" ? { state: source.state, record: source.record } : source
}
