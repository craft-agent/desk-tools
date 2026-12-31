import { join } from "node:path"
import { ToolError } from "../errors"
import { readEntries } from "../items/entries"
import { noPermission } from "../items/places"
import type { Desk } from "../layout/desk"
import { layoutCommand } from "../layout/refusal"
import { lookOnDesk } from "../projects/on-desk"
import { isPassedOver, recordName } from "../records/names"
import type { RecordProblem } from "../records/problems"
import { notARecordsFolder } from "../records/write"
import { readPersonFile, type PersonRecord } from "./record"

/** `person` is the name of the record's file without `.json`. */
export type Person = { person: string; record: PersonRecord }

export type People = {
  people: readonly Person[]
  /** `file` is from the desk's root. */
  broken: readonly { file: string; problems: readonly RecordProblem[] }[]
  /** Folders that hold something which is no record, from the desk's root. */
  notRecords: readonly string[]
  /** Folders of records that cannot be read, from the desk's root. */
  unread: readonly string[]
}

/** The folder of the records of people, refused where the layout names none. */
export function peopleFolder({ layout }: Desk, initCommand: string): string {
  const folder = layout.folders.people
  if (folder !== undefined) return folder
  throw new ToolError(
    "invalid_argument",
    `The layout names no folder for the records of people. A person adds one, such as "people": { "folder": "<name>" }, and runs \`${layoutCommand(initCommand, layout.file)}\`.`,
    { details: { reason: "no_people" } },
  )
}

/** Every record of the folder at the desk's root that the layout names for them. */
export async function readPeople(desk: Desk, folder: string, signal?: AbortSignal): Promise<People> {
  const at = join(desk.layout.root, folder)
  const entries = await readEntries(at, signal)
  if (entries === "unread") return { people: [], broken: [], notRecords: [], unread: [folder] }
  const people: Person[] = []
  const broken: People["broken"][number][] = []
  let stray = false
  for (const { name: entry } of entries) {
    if (isPassedOver(desk, entry)) continue
    const person = recordName(entry)
    if (person === undefined) {
      stray = true
      continue
    }
    const reading = await readPersonFile(join(at, entry), signal)
    if (reading.state === "there") people.push({ person, record: reading.record })
    if (reading.state === "broken") broken.push({ file: `${folder}/${entry}`, problems: reading.problems })
  }
  return { people, broken, notRecords: stray ? [folder] : [], unread: [] }
}

/**
 * The records for a call that writes one: refused where the folder of them is
 * no folder or cannot be read, since what is recorded is then not known.
 */
export async function peopleToChange(desk: Desk, folder: string, signal?: AbortSignal): Promise<People> {
  const look = await lookOnDesk(join(desk.layout.root, folder), folder)
  if (look !== undefined && look.kind !== "folder") throw notARecordsFolder(folder)
  const recorded = await readPeople(desk, folder, signal)
  if (recorded.unread.length > 0) throw noPermission(folder)
  return recorded
}
