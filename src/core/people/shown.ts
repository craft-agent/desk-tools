import { z } from "zod"
import { wherePath } from "../layout/problems"
import type { Person } from "./folder"
import { MATCH_KINDS, type Match } from "./match"
import { shownProjectSchema, type ToldProject } from "./projects"

export const shownPersonSchema = z.object({
  person: z.string().describe("The name of the record's file without .json, which a call can give as a query."),
  matched_by: z
    .enum(MATCH_KINDS)
    .optional()
    .describe("find: how the query means this person; handle_elsewhere and part_of_a_name are hints."),
  matched: z.string().optional().describe("find: the name that matched, or the service of the handle that did."),
  names: z.array(z.string()).describe("The first is the one to use in a text."),
  self: z.literal(true).optional().describe("The record of the person whose desk this is."),
  languages: z.array(z.string()).optional().describe("The languages to write in, the preferred one first."),
  time_zone: z.string().optional(),
  notes: z.array(z.string()).optional().describe("find: what helps to answer the person."),
  projects: z.array(shownProjectSchema).optional(),
  services: z
    .array(z.string())
    .optional()
    .describe("Where the person has a handle. Name the ones you need in contacts."),
  handles: z
    .record(z.string(), z.array(z.string()))
    .optional()
    .describe("Handles, numbers and addresses by their service, only for the services that contacts names."),
  other_keys: z
    .array(z.string())
    .optional()
    .describe("Keys in the record that no tool knows: the person's own, or misspelt ones."),
})

export type ShownPerson = z.infer<typeof shownPersonSchema>

type Shown = {
  /** The services whose handles the call asks for. */
  contacts: ReadonlySet<string>
  /** How a lookup found the person. A list has none, and leaves out what is noted of each. */
  match?: Match
  /** The person was looked up or written, and comes with what is noted of them. */
  noted?: boolean
  projects: readonly ToldProject[]
}

/**
 * The unknown keys that an answer names: those at the top of the record, and of
 * the projects only those of entries that it shows, by their place among them.
 */
function toldKeys(top: readonly string[], projects: readonly ToldProject[]): string[] {
  const ofProjects = projects.flatMap(({ otherKeys }, at) => otherKeys.map((key) => wherePath(["projects", at, key])))
  return [...top, ...ofProjects]
}

export function showPerson({ person, record }: Person, { contacts, match, noted, projects }: Shown): ShownPerson {
  const { names, self, languages, timeZone, notes, otherKeys } = record
  const held = Object.entries(record.handles).filter(([, handles]) => handles.length > 0)
  const asked = held.filter(([service]) => contacts.has(service))
  const unknown = toldKeys(otherKeys, projects)
  return {
    person,
    ...(match && { matched_by: match.matchedBy }),
    ...(match?.matched !== undefined && { matched: match.matched }),
    names: [...names],
    ...(self && { self: true as const }),
    ...(languages.length > 0 && { languages: [...languages] }),
    ...(timeZone !== undefined && { time_zone: timeZone }),
    ...((match || noted) && notes.length > 0 && { notes: [...notes] }),
    ...(projects.length > 0 && { projects: projects.map(({ shown }) => shown) }),
    ...(held.length > 0 && { services: held.map(([service]) => service) }),
    ...(asked.length > 0 && {
      handles: Object.fromEntries(asked.map(([service, handles]) => [service, [...handles]])),
    }),
    ...(unknown.length > 0 && { other_keys: unknown }),
  }
}
