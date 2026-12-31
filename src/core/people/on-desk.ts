import { join } from "node:path"
import { deskChanged, openDesk, type Desk } from "../layout/desk"
import { heldName } from "../items/places"
import type { Look } from "../moves/identity"
import { knownProjects } from "../projects/known"
import { lookOnDesk } from "../projects/on-desk"
import { brokenRecordError } from "../projects/refusals"
import { recordFileName, recordName } from "../records/names"
import { invalid } from "../records/refusals"
import type { ToolContext } from "../tool"
import { peopleHome, type TrashHome } from "../trash/places"
import { peopleFolder } from "./folder"
import { closedAreas } from "./projects"
import { readPersonSource, type PersonRecord } from "./record"
import type { Reached } from "./seen"

/** The desk of a call that writes a record of a person, with the home of those records. */
export type PeopleDesk = { desk: Desk; home: TrashHome }

/** The file of a record that is there, whatever it holds: where it is, and what a look found there. */
export type PersonFile = {
  /** As the volume spells the file. */
  person: string
  /** From the desk's root. */
  file: string
  at: string
  found: Look
}

/** A record that is there, with what a look found there before it was read, and its text. */
export type HeldPerson = PersonFile & {
  text: string
  /** As the text gives it, with the projects that are closed to the caller. */
  record: PersonRecord
}

export async function openPeople(ctx: ToolContext, initCommand: string): Promise<PeopleDesk> {
  const desk = await openDesk(ctx, initCommand)
  peopleFolder(desk, initCommand)
  return { desk, home: peopleHome(desk)! }
}

export async function reachedProjects(desk: Desk, signal?: AbortSignal): Promise<Reached> {
  const known = await knownProjects(desk, signal)
  return { known, closed: closedAreas(desk, known.areas) }
}

export function leftOutOf({ closed }: Reached): string[] {
  return [...closed].map(({ area }) => area.name)
}

/**
 * The file of the record of this name, `undefined` where nothing lies at its
 * place. What lies there and is no file is refused.
 */
export async function fileThere(home: TrashHome, person: string): Promise<PersonFile | undefined> {
  const at = join(home.at, recordFileName(person))
  // Looked at before it is read, so that a change in between is met as one when the file is replaced.
  const found = await lookOnDesk(at, home.path)
  if (found === undefined) return undefined
  const entry = await heldName(home.at, recordFileName(person))
  const name = recordName(entry) ?? person
  const file = `${home.path}/${entry}`
  if (found.kind !== "file") {
    const message = `"${file}" is taken by something that is no record of "${name}". A person moves it away first.`
    throw invalid(message, "taken")
  }
  return { person: name, file, at, found }
}

/**
 * The record of this name, `undefined` where nothing lies at its place. What
 * lies there and is no record is refused, as a broken one is.
 */
export async function recordThere(
  home: TrashHome,
  person: string,
  signal?: AbortSignal,
): Promise<HeldPerson | undefined> {
  const there = await fileThere(home, person)
  if (there === undefined) return undefined
  const source = await readPersonSource(there.at, signal)
  if (source.state === "missing") throw deskChanged()
  if (source.state === "broken") throw brokenRecordError(there.person, there.file, source.problems)
  return { ...there, text: source.text, record: source.record }
}
