import { ToolError } from "../errors"
import type { ItemKind } from "../items/kind"
import { recordName } from "../records/names"
import type { CallDescription, ToolOptions } from "../tool"
import { isReadable } from "../writes/prompt"
import { readPersonFile, type PersonRecord } from "./record"

/**
 * The command that empties the trash of the records of people on a layout
 * file's desk, with `person` for the versions of that record alone.
 */
export type PeopleEmptyCommand = (layoutFile: string, person?: string) => string

/**
 * Whose record a version in the trash is, by the `from` of its box, where it
 * can go back: a file at the place of a record, directly in the folder.
 * `undefined` for anything else.
 */
export function versionOf(from: string, kind: ItemKind): string | undefined {
  return kind === "file" ? recordName(from) : undefined
}

/** The record that a file holds, `undefined` where it cannot be read or is broken. */
export async function recordIn(at: string, signal?: AbortSignal): Promise<PersonRecord | undefined> {
  const reading = await readPersonFile(at, signal)
  return reading.state === "there" ? reading.record : undefined
}

/** Refuses a call that lets a record go or brings one back where a person could not read its prompt whole. */
export function requireShown(description: CallDescription, person: string, options?: ToolOptions): void {
  if (isReadable(description, options)) return
  const message = `The prompt about the record of "${person}" is longer than a person can read there. A person does this with their own tools.`
  throw new ToolError("invalid_argument", message, { details: { reason: "too_many" } })
}
