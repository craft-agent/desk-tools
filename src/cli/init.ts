import { isToolError, ToolError } from "../core"
import { throwIfAborted } from "../core/abort"
import { rootPath } from "../core/layout/folders"
import {
  layoutText,
  makeFolders,
  planFolders,
  proposeLayout,
  writeNewLayout,
  type FolderPlan,
} from "../core/layout/init"
import { loadLayout, type LayoutReading } from "../core/layout/load"
import { publicProblems, publicSummary } from "../core/layout/problems"
import { layoutCommand } from "../core/layout/refusal"
import { LAYOUT_FILE_OPTION, defaultLayoutFile } from "../entry/layout-file"
import { INIT_COMMAND } from "../entry/person-command"
import { PROJECT_PROFILE } from "../entry/profile"
import { visible } from "../entry/visible"
import { handleCommandError, printCommandError, usageError } from "./command-args"
import { EXIT_FAILED, EXIT_OK, askLine, atTerminal, type CommandIo } from "./command-io"
import { gatherAnswers } from "./init-answers"
import { AREA_FLAG, ROOT_FLAG, YES_FLAG, parseInitCommand, type InitCommand } from "./init-args"

const AGREEING_ANSWERS: readonly string[] = ["y", "yes"]

const CONFIRM_QUESTION = "Go ahead? [y/N] "

/** The heading of the folders a run made before something stopped it. */
const MADE_BEFORE = "Made before that:"

/** A layout whose folders may be made, with what there is to make. */
type ExistingDesk = { ready: boolean; plan: FolderPlan }

function asText(lines: readonly string[]): string {
  return lines.map((line) => `${line}\n`).join("")
}

function pathLines(paths: readonly string[]): string[] {
  return paths.map((path) => `  ${visible(path)}`)
}

/** A heading with its paths, or nothing when there is no path. */
function listed(heading: string, paths: readonly string[]): string[] {
  return paths.length === 0 ? [] : [heading, ...pathLines(paths)]
}

function blockedLines(plan: FolderPlan): string[] {
  return listed("Taken by something that is no folder of its own:", plan.blocked)
}

/** What to do next, with the command on a line of its own so that it can be pasted. */
function commandLines(purpose: string, file: string): string[] {
  return [`To ${purpose}, run:`, `  ${visible(layoutCommand(INIT_COMMAND, file))}`]
}

function plannedLines(folders: FolderPlan["make"]): string[] {
  return folders.map(({ path, restricted }) => `  ${visible(path)}${restricted ? " (for your account alone)" : ""}`)
}

/**
 * Why a layout is not ready. Places in the file can name a project, so only a
 * person at a terminal gets them; anyone else gets what a caller may be told.
 */
function faultLines(file: string, reading: Exclude<LayoutReading, { state: "ready" }>, io: CommandIo): string[] {
  const shown = visible(file)
  if (reading.state === "missing") return [`There is no layout at ${shown}.`, ...commandLines("make one", file)]
  if (reading.state === "unreadable") return [`The layout at ${shown} cannot be read. ${visible(reading.detail)}`]
  if (!atTerminal(io)) {
    const summary = visible(publicSummary(publicProblems(reading.problems)))
    return [`The layout at ${shown} is not valid: ${summary}.`, "Run this on a terminal to see each place."]
  }
  const places = reading.problems.map(({ where, detail }) => `  ${visible(where || "the file")}: ${visible(detail)}`)
  return [`The layout at ${shown} is not valid:`, ...places]
}

async function checkDesk({ file }: InitCommand, io: CommandIo): Promise<number> {
  const reading = await loadLayout(file, io.signal)
  if (reading.state !== "ready") {
    io.stdout(asText(faultLines(file, reading, io)))
    return EXIT_FAILED
  }
  const plan = await planFolders(reading.shape, undefined, io.signal)
  if (plan.make.length === 0 && plan.blocked.length === 0) {
    io.stdout(`The layout at ${visible(file)} is valid, and nothing is missing.\n`)
    return EXIT_OK
  }
  const missing = plan.make.map(({ path }) => path)
  io.stdout(
    asText([
      `The layout at ${visible(file)} is valid.`,
      ...listed("Not there yet:", missing),
      ...blockedLines(plan),
      ...(missing.length > 0 ? commandLines("make what is missing", file) : []),
    ]),
  )
  return plan.blocked.length > 0 ? EXIT_FAILED : EXIT_OK
}

function unchanged(io: CommandIo): number {
  printCommandError(io, "Nothing was changed.")
  return EXIT_FAILED
}

function requireYes({ yes }: InitCommand, io: CommandIo): void {
  if (!yes && !atTerminal(io)) throw usageError(`Without a terminal, init needs ${YES_FLAG}.`)
}

async function goesAhead({ yes }: InitCommand, io: CommandIo): Promise<boolean> {
  if (yes) return true
  const answer = await askLine(io, CONFIRM_QUESTION)
  return answer !== undefined && AGREEING_ANSWERS.includes(answer.trim().toLowerCase())
}

/**
 * Says why the layout that was just completed or written is not ready, if it
 * is not; `unsaid` are the folders made that no line has listed yet.
 */
async function reloaded(file: string, io: CommandIo, unsaid: readonly string[] = []): Promise<boolean> {
  const reading = await loadLayout(file, io.signal)
  if (reading.state === "ready") return true
  io.stderr(asText(listed(MADE_BEFORE, unsaid)))
  io.stdout(asText(faultLines(file, reading, io)))
  return false
}

/** Runs work that makes folders; when it throws, those already made are listed first, since they stay. */
async function listingMade<T>(io: CommandIo, made: readonly string[], work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (error) {
    io.stderr(asText(listed(MADE_BEFORE, made)))
    throw error
  }
}

/** What is said of a new desk: a harness finds the default file by itself, and any other only through its setting. */
function readyLine(file: string, io: CommandIo): string {
  if (file === defaultLayoutFile(io.env, io.profile ?? PROJECT_PROFILE)) {
    return `The desk is ready. Every harness whose settings name no other ${LAYOUT_FILE_OPTION} works on it from its next call on.`
  }
  return `The desk is ready. A harness works on it once its setting ${LAYOUT_FILE_OPTION} is ${visible(file)}.`
}

/** A missing layout: the folders are made before the file, so that an interruption leaves no layout without them. */
async function makeNewDesk(command: InitCommand, io: CommandIo): Promise<number> {
  requireYes(command, io)
  if (command.yes && (command.root === undefined || command.areas.length === 0)) {
    throw usageError(
      `With ${YES_FLAG} or without a terminal, a new layout needs ${ROOT_FLAG} and at least one ${AREA_FLAG}.`,
    )
  }
  const answers = await gatherAnswers(command, io)
  if (answers === undefined) return unchanged(io)
  const layout = proposeLayout(answers)
  const plan = await planFolders(layout, undefined, io.signal)
  if (plan.blocked.length > 0) {
    io.stderr(asText(blockedLines(plan)))
    return unchanged(io)
  }
  const text = layoutText(layout)
  const folders = plan.make.length === 0 ? [] : ["", "and makes these folders:", ...plannedLines(plan.make)]
  io.stderr(`This writes ${visible(command.file)}:\n\n${visible(text, { keepNewlines: true })}${asText(folders)}`)
  if (!(await goesAhead(command, io))) return unchanged(io)

  const made: string[] = []
  const ready = await listingMade(io, made, async () => {
    await makeFolders(plan, (path) => made.push(path), io.signal)
    throwIfAborted(io.signal)
    await writeNewLayout(command.file, text)
    return reloaded(command.file, io, made)
  })
  if (!ready) return EXIT_FAILED
  io.stdout(`${readyLine(command.file, io)}\n`)
  return EXIT_OK
}

/**
 * The layout whose folders may be made: a valid one, or one with nothing wrong
 * but a root that is not there yet, since a person may write the file first.
 */
async function existingDesk(reading: LayoutReading, signal?: AbortSignal): Promise<ExistingDesk | undefined> {
  if (reading.state === "ready") return { ready: true, plan: await planFolders(reading.shape, undefined, signal) }
  if (reading.state !== "invalid" || reading.shape === undefined) return undefined
  if (reading.problems.some(({ kind }) => kind !== "root")) return undefined
  const root = rootPath(reading.shape.root)
  const plan = await planFolders(reading.shape, undefined, signal)
  return root !== undefined && plan.make[0]?.path === root ? { ready: false, plan } : undefined
}

async function completeDesk(command: InitCommand, { ready, plan }: ExistingDesk, io: CommandIo): Promise<number> {
  const file = visible(command.file)
  if (command.newLayoutFlag !== undefined) {
    throw usageError(
      `There is a layout at ${file} already. Change it there; ${command.newLayoutFlag} is for a new one.`,
    )
  }
  if (plan.blocked.length > 0) {
    io.stderr(asText(blockedLines(plan)))
    return unchanged(io)
  }
  if (plan.make.length === 0) {
    io.stdout(`Nothing to do: the layout at ${file} is valid, and nothing is missing.\n`)
    return EXIT_OK
  }
  requireYes(command, io)
  io.stderr(asText(["This makes these folders:", ...plannedLines(plan.make)]))
  if (!(await goesAhead(command, io))) return unchanged(io)

  const made: string[] = []
  await listingMade(io, made, () => makeFolders(plan, (path) => made.push(path), io.signal))
  io.stdout(asText([`Made ${made.length} ${made.length === 1 ? "folder" : "folders"}.`, ...pathLines(made)]))
  if (ready) return EXIT_OK
  return (await reloaded(command.file, io)) ? EXIT_OK : EXIT_FAILED
}

async function makeDesk(command: InitCommand, io: CommandIo): Promise<number> {
  const reading = await loadLayout(command.file, io.signal)
  if (reading.state === "missing") return makeNewDesk(command, io)
  const desk = await existingDesk(reading, io.signal)
  if (desk !== undefined) return completeDesk(command, desk, io)
  if (reading.state !== "ready") io.stderr(asText(faultLines(command.file, reading, io)))
  return unchanged(io)
}

/** The error with its message made safe for a terminal, since it can quote a path or what was typed. */
function shownError(error: unknown): unknown {
  return isToolError(error) ? new ToolError(error.code, visible(error.message)) : error
}

/**
 * The `init` command, which a person runs: it makes the layout file and the
 * folders the layout names that are not there, after showing them and asking.
 * With `--check` it reports and writes nothing. Nothing that exists is moved,
 * renamed, changed or given another mode, so a second run changes nothing.
 * Resolves to the exit code: 0; 1 when nothing was changed or a run could not
 * finish, and from `--check` when the layout is missing, unreadable or invalid
 * or something else lies where a folder belongs, though not for a folder that
 * is only missing; 2 for a mistake in the command line.
 */
export async function runInitCommand(argv: string[], io: CommandIo): Promise<number> {
  let command: InitCommand
  try {
    command = parseInitCommand(argv, io)
  } catch (error) {
    return handleCommandError(shownError(error), io, { mode: "usage" })
  }
  try {
    throwIfAborted(io.signal)
    return command.check ? await checkDesk(command, io) : await makeDesk(command, io)
  } catch (error) {
    return handleCommandError(shownError(error), io, { mode: "auto", abortMessage: "Cancelled." })
  }
}
