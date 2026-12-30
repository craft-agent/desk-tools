import { ToolError } from "../errors"
import { findKnownProject } from "../projects/find"
import { lookOnDesk, requireWritable } from "../projects/on-desk"
import { recordFileName } from "../records/names"
import { invalid } from "../records/refusals"
import type { CallDescription, ToolContext } from "../tool"
import type { TrashHome } from "../trash/places"
import { trashTaker } from "../writes/checks"
import { identityOf, isReadable } from "../writes/prompt"
import type { GivenProject } from "./arguments"
import { describeEnsure } from "./ensure-prompt"
import { peopleToChange, type People } from "./folder"
import { personText, requireFields, requirePersonName, saysAll, type PersonFields } from "./new-record"
import { leftOutOf, openPeople, reachedProjects, recordThere, type HeldPerson, type PeopleDesk } from "./on-desk"
import { personProjects } from "./projects"
import { judgedPerson, toldPerson, type Reached } from "./seen"
import type { ShownPerson } from "./shown"
import { handlesOf, requireNoOtherSelf, somebodyElse, somebodyError } from "./somebody"

export type EnsureArgs = PersonFields & { person: string; another_person?: boolean }

/** A call that may run, with everything that it found and will do. */
export type EnsurePlan = {
  root: string
  /** As the record is to be, or is. */
  person: ShownPerson
  broken: People["broken"]
  leftOut: string[]
  /** The record that the call writes, and where; none where the record there says it all. */
  writing?: { home: TrashHome; file: string; text: string }
  description: CallDescription
}

/** The projects of a call by their paths, each found as every tool finds one. */
function projectsByPath({ known }: Reached, projects: PersonFields["projects"]): GivenProject[] | undefined {
  const found = projects?.map((entry) => ({ ...entry, project: findKnownProject(known, entry.project).path }))
  const twice = found?.find((entry, at) => found.findIndex(({ project }) => project === entry.project) !== at)
  if (twice !== undefined) throw invalid(`"${twice.project}" is given twice in projects. Give it once.`)
  return found
}

/** What a call for a record that is there comes to: nothing to write, or a refusal. */
function unchanged(
  args: EnsureArgs,
  projects: GivenProject[] | undefined,
  held: HeldPerson,
  reached: Reached,
): Pick<EnsurePlan, "person" | "description"> {
  const { record } = held
  const told = personProjects(reached.known, reached.closed, record.projects).map(({ shown }) => shown)
  if (!saysAll(args, projects, record, told)) {
    throw invalid(`"${held.person}" is recorded already. Change it with desk_person_edit.`, "recorded")
  }
  const description = describeEnsure({
    person: held.person,
    name: record.names[0]!,
    shared: [],
    broken: [],
    found: [held.file, held.text, ...identityOf(held.found)],
  })
  return { person: toldPerson(held.person, record, reached), description }
}

/** Fails where the system would not let a folder that the call changes be written, so that nobody is asked about it. */
async function requireMakeable({ desk, home }: PeopleDesk, person: string): Promise<void> {
  const there = (await lookOnDesk(home.at, home.path)) !== undefined
  // A folder that is not there yet is made in the desk's root.
  const changed = there ? [home.at, (await trashTaker(home)).at] : [desk.layout.root]
  await requireWritable(changed, person)
}

/** What a call for a new record writes, refused where somebody else has something of it. */
async function newRecord(
  args: EnsureArgs,
  projects: GivenProject[] | undefined,
  recorded: People,
  opened: PeopleDesk,
  reached: Reached,
  ctx: ToolContext,
): Promise<Pick<EnsurePlan, "person" | "writing" | "description">> {
  const { person } = args
  const somebody = somebodyElse(recorded.people, { names: args.names, handles: handlesOf(args.handles) })
  if (somebody.people.length > 0 && !args.another_person) throw somebodyError(somebody)
  if (args.self) requireNoOtherSelf(recorded.people)
  const text = personText(args, projects)
  const record = judgedPerson(text)
  await requireMakeable(opened, person)
  const description = describeEnsure({
    person,
    name: record.names[0]!,
    shared: somebody.people,
    broken: recorded.broken.map(({ file }) => file),
    text,
    found: [],
  })
  if (!isReadable(description, ctx.options)) {
    const message = `The record of "${person}" is longer than a person can read in the prompt. Give fewer names, handles or notes.`
    throw new ToolError("invalid_argument", message, { details: { reason: "too_many" } })
  }
  const { home } = opened
  const writing = { home, file: `${home.path}/${recordFileName(person)}`, text }
  return { person: toldPerson(person, record, reached), writing, description }
}

/**
 * What a call finds and will do, refused where it cannot run. The gate, the
 * description and the run all come through here, so each refuses alike.
 */
export async function ensurePlan(args: EnsureArgs, ctx: ToolContext, initCommand: string): Promise<EnsurePlan> {
  const opened = await openPeople(ctx, initCommand)
  const { desk, home } = opened
  requirePersonName(desk, args.person)
  requireFields(args)
  const reached = await reachedProjects(desk, ctx.signal)
  const projects = projectsByPath(reached, args.projects)
  const recorded = await peopleToChange(desk, home.path, ctx.signal)
  const held = await recordThere(home, args.person, ctx.signal)
  const plan = held
    ? unchanged(args, projects, held, reached)
    : await newRecord(args, projects, recorded, opened, reached, ctx)
  return { root: desk.layout.root, broken: recorded.broken, leftOut: leftOutOf(reached), ...plan }
}
