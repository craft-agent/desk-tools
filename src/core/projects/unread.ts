import type { ErrorDetails } from "../errors"

/** The most records that the message of a refusal names. */
const MAX_NAMED_RECORDS = 10

/** The most broken records that an answer lists. */
export const MAX_LISTED_RECORDS = 100

/**
 * What a refusal adds where records cannot be read, since what was `asked` for,
 * a name or an organization, can stand in one of them. `files` are those
 * records, and folders of records that cannot be read.
 */
export function unreadNote(
  files: readonly string[],
  asked: "name" | "organization",
): { message: string; details: ErrorDetails } {
  if (files.length === 0) return { message: "", details: {} }
  const named = files.slice(0, MAX_NAMED_RECORDS).join(", ")
  return {
    message: ` These records cannot be read, and the ${asked} can stand in one of them: ${named}.`,
    details: { unread_records: files.slice(0, MAX_LISTED_RECORDS) },
  }
}
