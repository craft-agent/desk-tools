import { throwIfAborted } from "../core/abort"
import { openDesk } from "../core/layout/desk"
import { orderLinks } from "../core/links/order"
import { INIT_COMMAND } from "../entry/person-command"
import { handleCommandError, shownError } from "./command-args"
import { EXIT_FAILED, EXIT_OK, type CommandIo } from "./command-io"
import { asText } from "./lines"
import { parseLinksCommand, type LinksCommand } from "./links-args"
import { linkLines } from "./links-lines"

async function orderDesk({ args, quiet, options }: LinksCommand, io: CommandIo): Promise<number> {
  const { signal } = io
  const desk = await openDesk({ options, signal }, INIT_COMMAND)
  const order = await orderLinks(desk, args, { signal })
  const check = args.check === true
  io.stdout(asText(linkLines(order, { check, quiet })))
  return !check && order.projects.some(({ failed }) => failed.length > 0) ? EXIT_FAILED : EXIT_OK
}

/**
 * The `links` command, which puts the links to clones in the projects' folders
 * in order, for a person or a timer. It asks nothing: it takes away only what
 * is derived. Resolves to the exit code: 0 when all was done and after
 * `--check`; 1 when something failed; 2 for a mistake in the command line.
 */
export async function runLinksCommand(argv: string[], io: CommandIo): Promise<number> {
  let command: LinksCommand
  try {
    command = parseLinksCommand(argv, io)
  } catch (error) {
    return handleCommandError(shownError(error), io, { mode: "usage" })
  }
  try {
    throwIfAborted(io.signal)
    return await orderDesk(command, io)
  } catch (error) {
    return handleCommandError(shownError(error), io, { mode: "auto", abortMessage: "Cancelled." })
  }
}
