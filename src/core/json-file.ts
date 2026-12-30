import { constants } from "node:fs"
import { lstat, open, type FileHandle } from "node:fs/promises"
import { throwIfAborted } from "./abort"
import { isAbortError } from "./errors"
import { hasSystemCode } from "./grant/store"
import { READ_FLAGS } from "./moves/disk"

const NOT_REGULAR = "It is no regular file."

const NOT_FOLLOWED = "It is a link, which is not followed."

/** What a person is told when the system refuses the file, by the system's code. */
const REFUSALS: Readonly<Record<string, string>> = {
  EACCES: "There is no permission to read it.",
  EPERM: "There is no permission to read it.",
  ENOTDIR: "A part of the path to it is no folder.",
  ELOOP: "The path to it runs through links that lead in a circle.",
  ENXIO: NOT_REGULAR,
  EOPNOTSUPP: NOT_REGULAR,
}

/** What is wrong with the bytes of a file that is to hold JSON; `detail` is one sentence for a person. */
export type JsonProblem = {
  kind: "too_large" | "not_text" | "not_json"
  detail: string
}

/** What the file at a path holds: nothing to read, bytes that are no JSON, or its text and the value of it. */
export type JsonReading =
  | { state: "missing" }
  | { state: "unreadable"; detail: string }
  | { state: "broken"; problem: JsonProblem }
  | { state: "parsed"; text: string; value: unknown }

type FileRules = { maxBytes: number; followLink: boolean }

type FileBytes = Extract<JsonReading, { state: "missing" | "unreadable" }> | { state: "read"; bytes: Buffer }

function unreadable(detail: string): FileBytes {
  return { state: "unreadable", detail }
}

function refusalDetail(error: unknown): string {
  const known = Object.entries(REFUSALS).find(([code]) => hasSystemCode(error, code))
  if (known !== undefined) return known[1]
  return error instanceof Error ? error.message : String(error)
}

/** Tells a path with nothing at it from a link whose target is gone, which both fail to open the same way. */
async function missingOrDangling(file: string): Promise<FileBytes> {
  try {
    if ((await lstat(file)).isSymbolicLink()) return unreadable("It is a link whose target is not there.")
  } catch (error) {
    return hasSystemCode(error, "ENOENT") ? { state: "missing" } : unreadable(refusalDetail(error))
  }
  return unreadable("It changed while it was being read.")
}

/** Whether a link lies at the path itself, asked only once the open has failed. */
async function isLinkItself(file: string): Promise<boolean> {
  try {
    return (await lstat(file)).isSymbolicLink()
  } catch {
    return false
  }
}

async function openFailure(file: string, error: unknown, followLink: boolean): Promise<FileBytes> {
  if (!followLink && (await isLinkItself(file))) return unreadable(NOT_FOLLOWED)
  return hasSystemCode(error, "ENOENT") ? missingOrDangling(file) : unreadable(refusalDetail(error))
}

/** The first `limit` bytes of a file, or all of a shorter one. */
export async function readAtMost(handle: FileHandle, limit: number, signal: AbortSignal | undefined): Promise<Buffer> {
  const buffer = Buffer.alloc(limit)
  let length = 0
  while (length < limit) {
    throwIfAborted(signal)
    const { bytesRead } = await handle.read(buffer, length, limit - length, length)
    if (bytesRead === 0) break
    length += bytesRead
  }
  return buffer.subarray(0, length)
}

/**
 * The bytes of the file, read from one handle so that what was judged a
 * regular file is what is read. Opening does not block, so a FIFO cannot hang
 * the call. One byte past the limit is read, which tells that it is passed.
 */
async function readBytes(
  file: string,
  { maxBytes, followLink }: FileRules,
  signal: AbortSignal | undefined,
): Promise<FileBytes> {
  let handle: FileHandle
  try {
    handle = await open(file, followLink ? constants.O_RDONLY | constants.O_NONBLOCK : READ_FLAGS)
  } catch (error) {
    return openFailure(file, error, followLink)
  }
  try {
    const stats = await handle.stat()
    if (stats.isDirectory()) return unreadable("It is a folder.")
    if (!stats.isFile()) return unreadable(NOT_REGULAR)
    return { state: "read", bytes: await readAtMost(handle, maxBytes + 1, signal) }
  } catch (error) {
    if (isAbortError(error)) throw error
    return unreadable(refusalDetail(error))
  } finally {
    await handle.close()
  }
}

function broken(kind: JsonProblem["kind"], detail: string): JsonReading {
  return { state: "broken", problem: { kind, detail } }
}

function parseBytes(bytes: Buffer, maxBytes: number): JsonReading {
  if (bytes.length > maxBytes) return broken("too_large", `It is larger than ${maxBytes / 1024} KiB.`)
  let text: string
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes)
  } catch {
    return broken("not_text", "Its bytes are not UTF-8.")
  }
  try {
    return { state: "parsed", text, value: JSON.parse(text) }
  } catch (error) {
    return broken("not_json", error instanceof Error ? error.message : String(error))
  }
}

/** Reads a file that is to hold JSON; a byte order mark in front of the text is passed over. */
export async function readJsonFile(file: string, rules: FileRules, signal?: AbortSignal): Promise<JsonReading> {
  const content = await readBytes(file, rules, signal)
  return content.state === "read" ? parseBytes(content.bytes, rules.maxBytes) : content
}
