import { z } from "zod"

/** The field by which a discard and a list of the trash say that neither has freed anything. */
export const toFreeSpaceField = z
  .string()
  .describe("What frees the space, which only a person does; tell it where room is wanted or the trash is to go.")

/** What `toFreeSpaceField` says, where `command` empties the trashes of the desk as a person types it. */
export function toFreeSpace(command: string): string {
  return `Nothing is freed before a person empties the trash, with this command in a terminal: ${command}`
}
