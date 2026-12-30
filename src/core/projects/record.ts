import { z } from "zod"
import { throwIfAborted } from "../abort"
import { isRecord } from "../describe"
import { readJsonFile, type JsonProblem } from "../json-file"
import { wherePath } from "../layout/problems"
import { repeatedKeyDetail, repeatedKeys } from "../layout/same-keys"

/** The version of the format that is read. */
export const RECORD_VERSION = 1

/** The most a record may hold, so that reading those of every project stays cheap. */
export const MAX_RECORD_BYTES = 64 * 1024

/** The most problems of one record that are told, so that a wrong file does not fill an answer. */
const MAX_PROBLEMS = 10

const MAX_NAMES = 20

const MAX_NAME_CHARACTERS = 100

const MAX_SUMMARY_CHARACTERS = 500

const MAX_LINKS = 50

const MAX_URL_CHARACTERS = 2000

/** A control character or one of the two separators that break a line without being one. */
const LINE_BREAK_OR_CONTROL = /[\p{Cc}\u2028\u2029]/u

const SPACE_OR_CONTROL = /[\s\p{Cc}]/u

const WEB_PROTOCOLS: ReadonlySet<string> = new Set(["http:", "https:"])

export const PROJECT_STATUSES = ["active", "ended"] as const

export type ProjectStatus = (typeof PROJECT_STATUSES)[number]

export const RECORD_PROBLEM_KINDS = [
  "unreadable",
  "too_large",
  "not_text",
  "not_json",
  "same_key",
  "unknown_version",
  "wrong_value",
] as const

export type RecordProblemKind = (typeof RECORD_PROBLEM_KINDS)[number]

function isWebAddress(value: string): boolean {
  try {
    return WEB_PROTOCOLS.has(new URL(value).protocol)
  } catch {
    return false
  }
}

/** Whether a text is longer than a number of code points. */
function isLonger(value: string, characters: number): boolean {
  return [...value].length > characters
}

function textFault(value: string, max: number): string | undefined {
  if (value === "") return "It is empty"
  if (LINE_BREAK_OR_CONTROL.test(value)) return "It has a line break or another control character"
  if (value !== value.trim()) return "It has a space at either end"
  return isLonger(value, max) ? `It has more than ${max} characters` : undefined
}

function addressFault(value: string): string | undefined {
  if (SPACE_OR_CONTROL.test(value)) return "An address has no white space and no control character"
  if (isLonger(value, MAX_URL_CHARACTERS)) return `It has more than ${MAX_URL_CHARACTERS} characters`
  return isWebAddress(value) ? undefined : "It is no http or https address"
}

function checkedText(fault: (value: string) => string | undefined) {
  return z.string().superRefine((value, context) => {
    const message = fault(value)
    if (message !== undefined) context.addIssue({ code: "custom", message })
  })
}

const nameSchema = checkedText((value) => textFault(value, MAX_NAME_CHARACTERS))

export const linkSchema = z.object({
  url: checkedText(addressFault),
  title: nameSchema.optional(),
})

/** The shape of a record. A key that is not here breaks nothing. */
export const recordSchema = z.object({
  /** For a person's editor; nothing reads it. */
  $schema: z.string().optional(),
  version: z.literal(RECORD_VERSION),
  names: z.array(nameSchema).max(MAX_NAMES, `It holds more than ${MAX_NAMES} names`).optional(),
  summary: checkedText((value) => textFault(value, MAX_SUMMARY_CHARACTERS)).optional(),
  status: z.enum(PROJECT_STATUSES).optional(),
  organization: nameSchema.optional(),
  links: z.array(linkSchema).max(MAX_LINKS, `It holds more than ${MAX_LINKS} links`).optional(),
})

export type ProjectRecord = {
  /** As the file gives them, none where it gives none. */
  names: readonly string[]
  summary?: string
  /** `active` where the file gives none. */
  status: ProjectStatus
  organization?: string
  links: readonly { title?: string; url: string }[]
  /** The keys that the format does not know, as places in the file, such as `links[0].label`. */
  otherKeys: readonly string[]
}

/** One thing that is wrong with a record, for a person: `detail` is one sentence. */
export type RecordProblem = {
  kind: RecordProblemKind
  /** The place in the file, such as `links[0].url`; empty for the file as a whole. */
  where: string
  detail: string
}

export type RecordReading =
  { state: "there"; record: ProjectRecord } | { state: "broken"; problems: readonly RecordProblem[] }

function unknownKeys(value: unknown, shape: object, path: readonly PropertyKey[]): string[] {
  if (!isRecord(value)) return []
  return Object.keys(value)
    .filter((key) => !Object.hasOwn(shape, key))
    .map((key) => wherePath([...path, key]))
}

function otherKeys(value: unknown): string[] {
  const links = isRecord(value) && Array.isArray(value.links) ? value.links : []
  return [
    ...unknownKeys(value, recordSchema.shape, []),
    ...links.flatMap((link, at) => unknownKeys(link, linkSchema.shape, ["links", at])),
  ]
}

function recordOf(data: z.output<typeof recordSchema>, value: unknown): ProjectRecord {
  const { names = [], summary, status = "active", organization, links = [] } = data
  return {
    names,
    ...(summary !== undefined && { summary }),
    status,
    ...(organization !== undefined && { organization }),
    links,
    otherKeys: otherKeys(value),
  }
}

/** The problem of a value that states another version, which is judged no further. */
function versionProblem(value: unknown): RecordProblem | undefined {
  if (!isRecord(value) || typeof value.version !== "number" || value.version === RECORD_VERSION) return undefined
  return { kind: "unknown_version", where: "version", detail: `Only version ${RECORD_VERSION} is read.` }
}

function wrongValues(error: z.ZodError | undefined): RecordProblem[] {
  return (error?.issues ?? []).map(({ path, message }): RecordProblem => {
    return { kind: "wrong_value", where: wherePath(path), detail: `${message}.` }
  })
}

/** What is wrong with a value as a record, such as one that is about to be written. */
export function valueProblems(value: unknown): RecordProblem[] {
  return wrongValues(recordSchema.safeParse(value).error).slice(0, MAX_PROBLEMS)
}

/** What a reader takes a record's text and the value of it for. */
export function judgeRecord(text: string, value: unknown): RecordReading {
  const otherVersion = versionProblem(value)
  if (otherVersion !== undefined) return { state: "broken", problems: [otherVersion] }
  const repeated = repeatedKeys(text, MAX_PROBLEMS).map((path): RecordProblem => {
    return { kind: "same_key", where: wherePath(path), detail: repeatedKeyDetail(path) }
  })
  const shaped = recordSchema.safeParse(value)
  if (shaped.success && repeated.length === 0) return { state: "there", record: recordOf(shaped.data, value) }
  return { state: "broken", problems: [...repeated, ...wrongValues(shaped.error)].slice(0, MAX_PROBLEMS) }
}

function brokenBy({
  kind,
  detail,
}: JsonProblem | { kind: "unreadable"; detail: string }): Extract<RecordReading, { state: "broken" }> {
  return { state: "broken", problems: [{ kind, where: "", detail }] }
}

/** A record as a file gives it, with its text where it can be read and is valid. */
export type RecordSource =
  (Extract<RecordReading, { state: "there" }> & { text: string }) | Exclude<RecordReading, { state: "there" }>

/**
 * Reads one record with its text; a link is not followed. It throws for a
 * cancellation alone, since nothing in a file may stop a call.
 */
export async function readRecordSource(
  file: string,
  signal?: AbortSignal,
): Promise<RecordSource | { state: "missing" }> {
  throwIfAborted(signal)
  const reading = await readJsonFile(file, { maxBytes: MAX_RECORD_BYTES, followLink: false }, signal)
  if (reading.state === "missing") return reading
  if (reading.state === "unreadable") return brokenBy({ kind: "unreadable", detail: reading.detail })
  if (reading.state === "broken") return brokenBy(reading.problem)
  const judged = judgeRecord(reading.text, reading.value)
  return judged.state === "there" ? { state: judged.state, record: judged.record, text: reading.text } : judged
}

/** Reads one record as `readRecordSource` does, without its text. */
export async function readRecordFile(
  file: string,
  signal?: AbortSignal,
): Promise<RecordReading | { state: "missing" }> {
  const source = await readRecordSource(file, signal)
  return source.state === "there" ? { state: source.state, record: source.record } : source
}
