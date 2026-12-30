import { z } from "zod"
import { ToolError } from "../errors"
import { countSchema, nextCursorField } from "../items/fields"
import { byName } from "../items/rows"
import { openDesk, type Desk } from "../layout/desk"
import { compareNames } from "../layout/names"
import { layoutCommand } from "../layout/refusal"
import { pageRequest, type Order } from "../page"
import { findKnownProject } from "../projects/find"
import { knownProjects } from "../projects/known"
import { problemOf, problemSchema } from "../records/problems"
import type { ToolContext } from "../tool"
import { readPeople, type People, type Person } from "./folder"
import { serviceKey } from "./handles"
import { personsMeant, type Match } from "./match"
import { closedAreas, personProjects } from "./projects"
import { shownPersonSchema, showPerson, type ShownPerson } from "./shown"

const MAX_FOUND = 50

const MAX_BROKEN = 50

type PeopleArgs = {
  method: "find" | "list"
  query?: string
  service?: string
  project?: string
  contacts?: string[]
  limit?: number
  cursor?: string
}

const brokenSchema = z.object({ file: z.string(), problems: z.array(problemSchema) })

export const peopleSchema = z.object({
  root: z.string().describe("The desk's folder, as an absolute path; every other path is relative to it."),
  people: z
    .array(shownPersonSchema)
    .describe("find: everybody the query can mean. list: the people of this page, by their first name."),
  people_total: countSchema.describe("How many people matched."),
  others: z
    .array(z.string())
    .optional()
    .describe("find: names of others that hold the query as a part, where somebody matches it whole."),
  broken_records: z
    .array(brokenSchema)
    .optional()
    .describe("Records that cannot be read, in which somebody can stand, the first ones by name."),
  broken_records_total: countSchema.optional().describe("How many records are broken."),
  not_records: z
    .array(z.string())
    .optional()
    .describe("The folder of the records, where something lies in it that is no record."),
  unread: z.array(z.string()).optional().describe("The folder of the records, where it cannot be read."),
  left_out: z.array(z.string()).describe("The areas with projects that are closed to this harness."),
  cursor: nextCursorField,
})

/** By the first name, people of one first name by the name of their file. */
const BY_FIRST_NAME: Order<ShownPerson> = {
  placeOf: (row) => ({ value: row.names[0]!, path: row.person }),
  compare: (a, b) => byName(a.value, b.value) || compareNames(a.path, b.path),
}

function peopleFolder({ layout }: Desk, initCommand: string): string {
  const folder = layout.folders.people
  if (folder !== undefined) return folder
  throw new ToolError(
    "invalid_argument",
    `The layout names no folder for the records of people. A person adds one, such as "people": { "folder": "<name>" }, and runs \`${layoutCommand(initCommand, layout.file)}\`.`,
    { details: { reason: "no_people" } },
  )
}

function beside({ broken, notRecords, unread }: People) {
  return {
    ...(broken.length > 0 && {
      broken_records: broken.slice(0, MAX_BROKEN).map(({ file, problems }) => ({
        file,
        problems: problems.map(problemOf),
      })),
      broken_records_total: broken.length,
    }),
    ...(notRecords.length > 0 && { not_records: [...notRecords] }),
    ...(unread.length > 0 && { unread: [...unread] }),
  }
}

/** The answer of both methods; which project is asked for is settled before a record is read. */
export async function answerPeople(args: PeopleArgs, ctx: ToolContext, initCommand: string) {
  const { method, query, service, project, contacts, limit, cursor } = args
  const isList = method === "list"
  // `find` has no further pages: it takes the order and the most rows from here, and gives no cursor.
  const pageOf = pageRequest({ read: "people", method, project }, isList ? { limit, cursor } : { limit: MAX_FOUND })
  const desk = await openDesk(ctx, initCommand)
  const folder = peopleFolder(desk, initCommand)
  const known = await knownProjects(desk, ctx.signal)
  const closed = closedAreas(desk, known.areas)
  const asked = project === undefined ? undefined : findKnownProject(known, project).path
  const recorded = await readPeople(desk, folder, ctx.signal)
  const wanted = new Set(contacts?.map(serviceKey))
  const show = (person: Person, match?: Match) =>
    showPerson(person, {
      contacts: wanted,
      match,
      projects: personProjects(known, closed, person.record.projects),
    })
  const worksOnAsked = ({ projects = [] }: ShownPerson) =>
    asked === undefined || projects.some((entry) => entry.project === asked)
  const meant = isList ? undefined : personsMeant(recorded.people, query!, service)
  const rows = meant
    ? meant.matches.map((match) => show(match.person, match))
    : recorded.people.map((person) => show(person)).filter(worksOnAsked)
  const page = pageOf(rows, BY_FIRST_NAME)
  return {
    root: desk.layout.root,
    people: page.rows,
    people_total: rows.length,
    ...(meant && meant.others.length > 0 && { others: meant.others }),
    ...beside(recorded),
    left_out: [...closed].map(({ area }) => area.name),
    ...(isList && page.cursor !== undefined && { cursor: page.cursor }),
  }
}
