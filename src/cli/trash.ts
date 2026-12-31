import { throwIfAborted } from "../core/abort"
import { openDesk } from "../core/layout/desk"
import { peopleFolder } from "../core/people/folder"
import { emptyTrash, findDoomed } from "../core/trash/empty"
import { INIT_COMMAND } from "../entry/person-command"
import { handleCommandError, printCommandError, shownError, usageError } from "./command-args"
import { EXIT_FAILED, EXIT_OK, askLine, atTerminal, type CommandIo } from "./command-io"
import { CHECK_FLAG, parseTrashCommand, type TrashCommand } from "./trash-args"
import { counted, doomedCount, endedLines, homeName, isAgreed, questionFor, shownLines } from "./trash-lines"

const NO_TERMINAL = `trash empty deletes for good, so a person runs it, in a terminal where it can ask. ${CHECK_FLAG} shows what would go.`

function asText(lines: readonly string[]): string {
  return lines.map((line) => `${line}\n`).join("")
}

async function emptyDesk({ check, scope, options }: TrashCommand, io: CommandIo): Promise<number> {
  // Before anything is looked at: whoever cannot be asked learns nothing by a run that deletes.
  if (!check && !atTerminal(io)) throw usageError(NO_TERMINAL)
  const { signal } = io
  const desk = await openDesk({ options, signal }, INIT_COMMAND)
  if (scope.person !== undefined) peopleFolder(desk, INIT_COMMAND)
  io.stderr("Looking through the trashes.\n")
  const doomed = await findDoomed(desk, scope, { signal })
  io.stdout(asText(shownLines(doomed, scope)))
  if (check || doomedCount(doomed) === 0) return EXIT_OK
  if (!isAgreed(await askLine(io, questionFor(doomed)), doomed)) {
    printCommandError(io, "Nothing was deleted.")
    return EXIT_FAILED
  }
  throwIfAborted(signal)
  const done = await emptyTrash(doomed, {
    signal,
    onHome: (home, items) => io.stderr(`Deleting in ${homeName(home)}: ${counted(items, "item")}\n`),
  })
  io.stdout(asText(endedLines(done)))
  return done.stayed.length > 0 || done.interrupted ? EXIT_FAILED : EXIT_OK
}

/**
 * The `trash empty` command, which a person runs: the one thing that deletes.
 * It shows what lies in the trashes, asks on the terminal, and deletes what it
 * showed and nothing that came later. With `--check` it deletes nothing. No
 * flag answers for the person. Resolves to the exit code: 0 when all went or
 * there was nothing; 1 when nothing was agreed to or something stayed; 2 for a
 * mistake in the command line.
 */
export async function runTrashCommand(argv: string[], io: CommandIo): Promise<number> {
  let command: TrashCommand
  try {
    command = parseTrashCommand(argv, io)
  } catch (error) {
    return handleCommandError(shownError(error), io, { mode: "usage" })
  }
  try {
    throwIfAborted(io.signal)
    return await emptyDesk(command, io)
  } catch (error) {
    return handleCommandError(shownError(error), io, { mode: "auto", abortMessage: "Cancelled." })
  }
}
