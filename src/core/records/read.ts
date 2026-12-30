import type { z } from "zod"
import { throwIfAborted } from "../abort"
import { isRecord } from "../describe"
import { readJsonFile, type JsonProblem } from "../json-file"
import { wherePath } from "../layout/problems"
import { repeatedKeyDetail, repeatedKeys } from "../layout/same-keys"
import { withoutSecondFaults } from "../schema-issues"
import type { RecordProblem } from "./problems"

/** The version of the formats that is read. */
export const RECORD_VERSION = 1

/** The most a record may hold, so that reading all of them stays cheap. */
export const MAX_RECORD_BYTES = 64 * 1024

/** The most problems of one record that are told, so that a wrong file does not fill an answer. */
const MAX_PROBLEMS = 10

type Broken = { state: "broken"; problems: readonly RecordProblem[] }

type Missing = { state: "missing" }

export type Reading<T> = { state: "there"; record: T } | Broken

/** A record as a file gives it, with its text where it can be read and is valid. */
export type Source<T> = { state: "there"; record: T; text: string } | Broken

/** What tells one kind of record from another: its shape, and what is made of a value that has it. */
export type RecordFormat<S extends z.ZodType, T> = {
  schema: S
  /** `value` is the value as the file gives it, the keys that the schema does not know among them. */
  recordOf: (data: z.output<S>, value: unknown) => T
}

export function unknownKeys(value: unknown, shape: object, path: readonly PropertyKey[]): string[] {
  if (!isRecord(value)) return []
  return Object.keys(value)
    .filter((key) => !Object.hasOwn(shape, key))
    .map((key) => wherePath([...path, key]))
}

/** The problem of a value that states another version, which is judged no further. */
function versionProblem(value: unknown): RecordProblem | undefined {
  if (!isRecord(value) || typeof value.version !== "number" || value.version === RECORD_VERSION) return undefined
  return { kind: "unknown_version", where: "version", detail: `Only version ${RECORD_VERSION} is read.` }
}

function wrongValues(error: z.ZodError | undefined): RecordProblem[] {
  return withoutSecondFaults(error?.issues ?? []).map(({ path, message }): RecordProblem => {
    return { kind: "wrong_value", where: wherePath(path), detail: `${message}.` }
  })
}

/** What is wrong with a value as a record of this shape, such as one that is about to be written. */
export function valueProblems(value: unknown, schema: z.ZodType): RecordProblem[] {
  return wrongValues(schema.safeParse(value).error).slice(0, MAX_PROBLEMS)
}

/** What a reader takes a record's text and the value of it for. */
export function judgeRecord<S extends z.ZodType, T>(
  text: string,
  value: unknown,
  format: RecordFormat<S, T>,
): Reading<T> {
  const otherVersion = versionProblem(value)
  if (otherVersion !== undefined) return { state: "broken", problems: [otherVersion] }
  const repeated = repeatedKeys(text, MAX_PROBLEMS).map((path): RecordProblem => {
    return { kind: "same_key", where: wherePath(path), detail: repeatedKeyDetail(path) }
  })
  const shaped = format.schema.safeParse(value)
  if (shaped.success && repeated.length === 0) return { state: "there", record: format.recordOf(shaped.data, value) }
  return { state: "broken", problems: [...repeated, ...wrongValues(shaped.error)].slice(0, MAX_PROBLEMS) }
}

function brokenBy({ kind, detail }: JsonProblem | { kind: "unreadable"; detail: string }): Broken {
  return { state: "broken", problems: [{ kind, where: "", detail }] }
}

/**
 * Reads one record with its text; a link is not followed. It throws for a
 * cancellation alone, since nothing in a file may stop a call.
 */
export async function readRecordSource<S extends z.ZodType, T>(
  file: string,
  format: RecordFormat<S, T>,
  signal?: AbortSignal,
): Promise<Source<T> | Missing> {
  throwIfAborted(signal)
  const reading = await readJsonFile(file, { maxBytes: MAX_RECORD_BYTES, followLink: false }, signal)
  if (reading.state === "missing") return reading
  if (reading.state === "unreadable") return brokenBy({ kind: "unreadable", detail: reading.detail })
  if (reading.state === "broken") return brokenBy(reading.problem)
  const judged = judgeRecord(reading.text, reading.value, format)
  return judged.state === "there" ? { ...judged, text: reading.text } : judged
}

/** Reads one record as `readRecordSource` does, without its text. */
export async function readRecord<S extends z.ZodType, T>(
  file: string,
  format: RecordFormat<S, T>,
  signal?: AbortSignal,
): Promise<Reading<T> | Missing> {
  const source = await readRecordSource(file, format, signal)
  return source.state === "there" ? { state: source.state, record: source.record } : source
}
