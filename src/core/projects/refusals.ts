import { ToolError } from "../errors"
import { projectsNamed } from "./find"
import type { KnownProject } from "./known"
import { spokenKey } from "../records/names"
import type { RecordProblem } from "./record"
import { problemOf } from "./shown"

export function invalid(message: string, reason?: string): ToolError {
  return new ToolError("invalid_argument", message, reason === undefined ? {} : { details: { reason } })
}

/** The refusal of what a record cannot hold, naming each problem as a broken record names its own. */
export function unholdableError(problems: readonly RecordProblem[]): ToolError {
  const told = problems.map(({ where, detail }) => (where === "" ? detail : `${where}: ${detail}`)).join(" ")
  return new ToolError("invalid_argument", `A record cannot hold what the call gives. ${told}`, {
    details: { problems: problems.map(problemOf) },
  })
}

export function brokenRecordError(path: string, file: string, problems: readonly RecordProblem[]): ToolError {
  const message = `The record of "${path}" is broken. A person puts it right first: ${file}.`
  const details = { reason: "broken_record", problems: problems.map(problemOf) }
  return new ToolError("invalid_argument", message, { details })
}

/**
 * The projects that have a name which a call brings to `own`, by name; none
 * that the caller does not see is asked.
 */
export function sharedNames(projects: readonly KnownProject[], brought: readonly string[], own?: KnownProject) {
  const once = new Map(brought.map((given) => [spokenKey(given), given]))
  return [...once.values()].flatMap((given) => {
    const others = projectsNamed(projects, given).filter((other) => other !== own)
    return others.length > 0 ? [{ name: given, projects: others.map(({ path }) => path) }] : []
  })
}

export function sharedError(shared: ReturnType<typeof sharedNames>): ToolError {
  const told = shared.map(({ name, projects }) => `"${name}" is a name of ${projects.join(", ")} already.`)
  const message = `${told.join(" ")} Choose another, or say shared_name: true where the person wants both to have it.`
  const projects = [...new Set(shared.flatMap((one) => one.projects))]
  return new ToolError("invalid_argument", message, { details: { reason: "shared_name", names: shared, projects } })
}
