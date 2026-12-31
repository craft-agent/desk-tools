import { z } from "zod"

/** The field by which a discard and a list of the trash say that neither has freed anything. */
export const toFreeSpaceField = z
  .string()
  .describe("What frees the space, which only a person does; tell it where room is wanted or the trash is to go.")

/** What `toFreeSpaceField` says, where `command` empties the trashes of the desk as a person types it. */
export function toFreeSpace(command: string): string {
  return `Nothing is freed before a person empties the trash. In a terminal of their own, this command goes through the whole desk, shows what lies in its trashes and asks before it deletes any of it: ${command}`
}

/** The field by which an answer about one record says that it is not deleted yet. */
export const toDeleteRecordField = z
  .string()
  .describe("What deletes the record, which only a person does; tell it where somebody is to be forgotten.")

/** What `toDeleteRecordField` says, where `command` deletes the versions of one record as a person types it. */
export function toDeleteRecord(command: string): string {
  return `The record is not deleted before a person does it. In a terminal of their own, this command says how many versions of it lie in the trash and asks before it deletes them, and nothing else: ${command}`
}
