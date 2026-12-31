import { z } from "zod"
import { isRecord } from "../describe"
import {
  judgeRecord as judge,
  readRecord,
  readRecordSource as readSource,
  RECORD_VERSION,
  unknownKeys,
  type Reading,
  type RecordFormat,
  type Source,
} from "../records/read"
import { checkedText, isLonger, nameSchema, textFault } from "../records/text"
import { addressText, repositoryAddress, type RepositoryAddress } from "../repositories/address"

const MAX_NAMES = 20

const MAX_SUMMARY_CHARACTERS = 500

const MAX_LINKS = 50

const MAX_URL_CHARACTERS = 2000

export const MAX_REPOSITORIES = 100

/** In front of an entry of `repositories`, it leaves out what the address names. */
const LEFT_OUT_MARK = "!"

const SPACE_OR_CONTROL = /[\s\p{Cc}]/u

const WEB_PROTOCOLS: ReadonlySet<string> = new Set(["http:", "https:"])

export const PROJECT_STATUSES = ["active", "ended"] as const

export type ProjectStatus = (typeof PROJECT_STATUSES)[number]

function isWebAddress(value: string): boolean {
  try {
    return WEB_PROTOCOLS.has(new URL(value).protocol)
  } catch {
    return false
  }
}

function addressFault(value: string): string | undefined {
  if (SPACE_OR_CONTROL.test(value)) return "An address has no white space and no control character"
  if (isLonger(value, MAX_URL_CHARACTERS)) return `It has more than ${MAX_URL_CHARACTERS} characters`
  return isWebAddress(value) ? undefined : "It is no http or https address"
}

export const linkSchema = z.object({
  url: checkedText(addressFault),
  title: nameSchema.optional(),
})

/** One entry of `repositories`; `text` is as the file has it. */
export type RepositoryEntry = { text: string; address: RepositoryAddress; leftOut: boolean }

export function repositoryEntry(text: string): RepositoryEntry | undefined {
  const leftOut = text.startsWith(LEFT_OUT_MARK)
  const address = repositoryAddress(leftOut ? text.slice(LEFT_OUT_MARK.length) : text)
  return address && { text, address, leftOut }
}

const repositoryFault = (value: string) => (repositoryEntry(value) ? undefined : "It is no address of a repository")

export const repositoryTextSchema = checkedText(repositoryFault)

/** An entry by its address alone, without what else its text holds, such as a user. */
export function writtenEntry({ address, leftOut }: RepositoryEntry): string {
  return `${leftOut ? LEFT_OUT_MARK : ""}${addressText(address)}`
}

/** The `writtenEntry` of a text that is known to be an entry. */
export function writtenText(text: string): string {
  return writtenEntry(repositoryEntry(text)!)
}

/** What two entries are compared by, each as `writtenEntry` gives it: its address, in any case, and its mark. */
export function entryKey(written: string): string {
  return written.toLowerCase()
}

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
  repositories: z
    .array(repositoryTextSchema)
    .max(MAX_REPOSITORIES, `It holds more than ${MAX_REPOSITORIES} repositories`)
    .optional(),
})

export type ProjectRecord = {
  /** As the file gives them, none where it gives none. */
  names: readonly string[]
  summary?: string
  /** `active` where the file gives none. */
  status: ProjectStatus
  organization?: string
  links: readonly { title?: string; url: string }[]
  repositories: readonly RepositoryEntry[]
  /** The keys that the format does not know, as places in the file, such as `links[0].label`. */
  otherKeys: readonly string[]
}

export type RecordReading = Reading<ProjectRecord>

/** Whether a record names a repository of the project's own, beside what it leaves out. */
export function namesRepository({ repositories }: ProjectRecord): boolean {
  return repositories.some(({ leftOut }) => !leftOut)
}

function otherKeys(value: unknown): string[] {
  const links = isRecord(value) && Array.isArray(value.links) ? value.links : []
  return [
    ...unknownKeys(value, recordSchema.shape, []),
    ...links.flatMap((link, at) => unknownKeys(link, linkSchema.shape, ["links", at])),
  ]
}

function recordOf(data: z.output<typeof recordSchema>, value: unknown): ProjectRecord {
  const { names = [], summary, status = "active", organization, links = [], repositories = [] } = data
  return {
    names,
    ...(summary !== undefined && { summary }),
    status,
    ...(organization !== undefined && { organization }),
    links,
    repositories: repositories.map((text) => repositoryEntry(text)!),
    otherKeys: otherKeys(value),
  }
}

const FORMAT: RecordFormat<typeof recordSchema, ProjectRecord> = { schema: recordSchema, recordOf }

/** What a reader takes the text of a project's record and the value of it for. */
export function judgeRecord(text: string, value: unknown): RecordReading {
  return judge(text, value, FORMAT)
}

/** Reads the record of a project with its text, as `readRecordSource` of the records does. */
export function readRecordSource(
  file: string,
  signal?: AbortSignal,
): Promise<Source<ProjectRecord> | { state: "missing" }> {
  return readSource(file, FORMAT, signal)
}

/** Reads the record of a project; a link is not followed. */
export function readRecordFile(file: string, signal?: AbortSignal): Promise<RecordReading | { state: "missing" }> {
  return readRecord(file, FORMAT, signal)
}
