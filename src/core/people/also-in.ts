import { z } from "zod"
import { compareNames } from "../layout/names"
import type { Person } from "./folder"
import { servicesWith, standsIn } from "./match"
import { personProjects } from "./projects"
import type { PersonRecord } from "./record"
import type { Reached } from "./seen"
import { handlesOf, type Handle } from "./somebody"

/** The most records that `also_in` names. */
const MAX_ALSO_IN = 50

export const alsoInSchema = z.object({
  person: z.string().describe("The name of the record's file without .json."),
  services: z
    .array(z.string())
    .optional()
    .describe("The services on which that record has a handle of this person, which contacts takes."),
  note: z.literal(true).optional().describe("A note there names this person."),
})

type AlsoIn = z.infer<typeof alsoInSchema>

/** The notes of a record that count for this caller: its own, and those of the projects that it is told of. */
function toldNotes({ notes, projects }: PersonRecord, { known, closed }: Reached): string[] {
  const ofProjects = personProjects(known, closed, projects).flatMap(({ shown }) => shown.note ?? [])
  return [...notes, ...ofProjects]
}

/** The services on which a record has one of these handles, in the record's order. */
function servicesHeld(other: Person, handles: readonly Handle[]): string[] {
  const held = new Set(handles.flatMap(({ service, handle }) => servicesWith(other, handle, service)))
  return Object.keys(other.record.handles).filter((service) => held.has(service))
}

/**
 * The other records that have a handle of a person or name them in a note, the
 * first ones by name, and how many there are; nothing where there is none.
 */
export function alsoIn(people: readonly Person[], own: Person, reached: Reached) {
  const handles = handlesOf(own.record.handles)
  const isNamedIn = ({ record }: Person) =>
    toldNotes(record, reached).some((note) => own.record.names.some((name) => standsIn(note, name)))
  const found = people
    .filter((other) => other !== own)
    .flatMap((other): AlsoIn[] => {
      const services = servicesHeld(other, handles)
      const isNamed = isNamedIn(other)
      if (services.length === 0 && !isNamed) return []
      const { person } = other
      return [{ person, ...(services.length > 0 && { services }), ...(isNamed && { note: true as const }) }]
    })
    .sort((a, b) => compareNames(a.person, b.person))
  return found.length === 0 ? {} : { also_in: found.slice(0, MAX_ALSO_IN), also_in_total: found.length }
}
