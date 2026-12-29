import { AUDIENCES, DEFAULT_AUDIENCE, type Audience } from "../core/layout/audience"
import { checkLayout } from "../core/layout/check"
import { rootPath } from "../core/layout/folders"
import { proposeLayout, type InitAnswers } from "../core/layout/init"
import { visible } from "../entry/visible"
import { usageError } from "./command-args"
import { askLine, type CommandIo } from "./command-io"
import { asAudience, type InitCommand } from "./init-args"

const ROOT_QUESTION = "Where is the desk, or where should it be? An absolute path, or one that starts with ~/: "
const AREAS_QUESTION = "Which folders at its root group the projects? Names, with commas between them: "
const INBOX_QUESTION = `Who may see what lies in the inbox? [${DEFAULT_AUDIENCE}] `

const AUDIENCE_TABLE = `Who may see what lies in a project:
  public      everyone; it may be published
  shared      you, your agents, and those who work on the project, such as a team or a client
  private     you and your agents
  restricted  you and the harnesses whose settings name it
`

/** What an answer to a question stands for, or why it does not hold. */
type Judged<T> = { value: T } | { fault: string }

/** Asks until an answer holds; `undefined` when there is no answer. */
async function askUntil<T>(
  io: CommandIo,
  prompt: string,
  judge: (answer: string) => Judged<T>,
): Promise<T | undefined> {
  for (;;) {
    const answer = await askLine(io, prompt)
    if (answer === undefined) return undefined
    const judged = judge(answer.trim())
    if ("value" in judged) return judged.value
    io.stderr(`${visible(judged.fault)}\n`)
  }
}

function judgeRoot(root: string): Judged<string> {
  if (rootPath(root) !== undefined) return { value: root }
  return { fault: "The desk needs an absolute path, or one that starts with ~/." }
}

/** What the layout's own rules say against these areas, in one line; empty when nothing does. */
function areaFaults(areas: InitAnswers["areas"]): string {
  const proposed = proposeLayout({ root: "~", areas, inbox: DEFAULT_AUDIENCE })
  return checkLayout(proposed)
    .problems.map(({ detail }) => detail)
    .join(" ")
}

function judgeNames(answer: string): Judged<string[]> {
  const names = answer
    .split(",")
    .map((name) => name.trim())
    .filter((name) => name !== "")
  if (names.length === 0) return { fault: "Give at least one name." }
  const fault = areaFaults(names.map((name) => ({ name, audience: DEFAULT_AUDIENCE })))
  return fault === "" ? { value: names } : { fault }
}

function judgeAudience(answer: string): Judged<Audience> {
  const audience = answer === "" ? DEFAULT_AUDIENCE : asAudience(answer)
  if (audience !== undefined) return { value: audience }
  return { fault: `Answer with one of ${AUDIENCES.join(", ")}.` }
}

async function askAreas(io: CommandIo): Promise<InitAnswers["areas"] | undefined> {
  const names = await askUntil(io, AREAS_QUESTION, judgeNames)
  if (names === undefined) return undefined
  io.stderr(AUDIENCE_TABLE)
  const areas: InitAnswers["areas"][number][] = []
  for (const name of names) {
    const question = `Who may see the projects in "${visible(name)}"? [${DEFAULT_AUDIENCE}] `
    const audience = await askUntil(io, question, judgeAudience)
    if (audience === undefined) return undefined
    areas.push({ name, audience })
  }
  return areas
}

/**
 * The answers for a new layout, from the flags and, without `--yes`, by asking
 * for the rest; `undefined` when one is not given. The caller has made sure
 * that a person can be asked, or that the flags leave nothing needed open.
 */
export async function gatherAnswers(command: InitCommand, io: CommandIo): Promise<InitAnswers | undefined> {
  if (command.root !== undefined) {
    const judged = judgeRoot(command.root)
    if ("fault" in judged) throw usageError(judged.fault)
  }
  const fault = areaFaults(command.areas)
  if (fault !== "") throw usageError(fault)

  const asks = !command.yes
  const root = command.root ?? (await askUntil(io, ROOT_QUESTION, judgeRoot))
  if (root === undefined) return undefined
  if (command.areas.length > 0 && command.inbox === undefined && asks) io.stderr(AUDIENCE_TABLE)
  const areas = command.areas.length > 0 ? command.areas : await askAreas(io)
  if (areas === undefined) return undefined
  const inbox = command.inbox ?? (asks ? await askUntil(io, INBOX_QUESTION, judgeAudience) : DEFAULT_AUDIENCE)
  return inbox === undefined ? undefined : { root, areas, inbox }
}
