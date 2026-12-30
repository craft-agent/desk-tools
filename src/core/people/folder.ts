import { join } from "node:path"
import { readEntries } from "../items/entries"
import type { Desk } from "../layout/desk"
import { isPassedOver, recordName } from "../records/names"
import type { RecordProblem } from "../records/problems"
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
