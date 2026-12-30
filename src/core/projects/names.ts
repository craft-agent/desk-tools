import { nameKey } from "../layout/names"

const WHITE_SPACE_RUN = /\s+/g

/**
 * The form in which two names that people use for a project are compared: as a
 * volume compares names, and without regard to the width of a letter or to how
 * many spaces stand between two words.
 */
export function spokenKey(name: string): string {
  return nameKey(name.normalize("NFKC")).replace(WHITE_SPACE_RUN, " ").trim()
}
