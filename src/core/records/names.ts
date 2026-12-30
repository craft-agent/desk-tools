import type { Desk } from "../layout/desk"
import { isDotName, isPlainName, nameKey } from "../layout/names"

const WHITE_SPACE_RUN = /\s+/g

const RECORD_SUFFIX = ".json"

/**
 * The form in which two names that people use for one thing are compared: as a
 * volume compares names, and without regard to the width of a letter or to how
 * many spaces stand between two words.
 */
export function spokenKey(name: string): string {
  return nameKey(name.normalize("NFKC")).replace(WHITE_SPACE_RUN, " ").trim()
}

/** Whether a folder of records is read as though an entry were not there: a person's own under a dot name, or the trash. */
export function isPassedOver({ layout }: Desk, entry: string): boolean {
  return isDotName(entry) || nameKey(entry) === nameKey(layout.folders.trash)
}

/** What the file of a record is called, by the name of what the record is of. */
export function recordFileName(name: string): string {
  return `${name}${RECORD_SUFFIX}`
}

/** The name of what an entry is the record of, or `undefined` where it is none. */
export function recordName(entry: string): string | undefined {
  if (!entry.endsWith(RECORD_SUFFIX)) return undefined
  const name = entry.slice(0, -RECORD_SUFFIX.length)
  return isPlainName(name) && !isDotName(name) ? name : undefined
}

/** The records of people whose file is called so: those spelled like it, else all that a volume takes it for. */
export function calledSo<T extends { person: string }>(records: readonly T[], given: string): T[] {
  const spelled = records.filter(({ person }) => person === given)
  return spelled.length > 0 ? spelled : records.filter(({ person }) => nameKey(person) === nameKey(given))
}
