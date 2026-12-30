import { isAbortError, isToolError, ToolError } from "../core"
import { LAYOUT_FILE_FLAG } from "../core/layout/refusal"
import { parseLayoutFileOnly } from "../entry/settings"
import { visible } from "../entry/visible"
import { PROJECT } from "../project"
import { EXIT_FAILED, EXIT_USAGE, type CommandIo } from "./command-io"

export { LAYOUT_FILE_FLAG }

/**
 * The flags a command takes: those with a value (`--flag value` or
 * `--flag=value`), the switches, and those with a value that may be given
 * more than once (`lists`).
 */
export type FlagParserSpec<V extends string = string, S extends string = string, L extends string = string> = {
  values?: readonly V[]
  switches?: readonly S[]
  lists?: readonly L[]
}

/** What `parseFlagArgs` found; `rest` is every argument that is not one of the given flags. */
export type ParsedFlagArgs<V extends string, S extends string, L extends string = string> = {
  values: Partial<Record<V, string>>
  switches: Set<S>
  /** Every value of each list flag in the order given; empty for a flag that is absent. */
  lists: Record<L, string[]>
  rest: string[]
}

/** How `handleCommandError` chooses the exit code of a `ToolError`. */
export type CommandErrorMode =
  /** Always `EXIT_FAILED`: the work failed. */
  | "failed"
  /** Always `EXIT_USAGE`: the command line was wrong. */
  | "usage"
  /** `EXIT_USAGE` for `invalid_argument`, else `EXIT_FAILED`: the command line named something that is not there. */
  | "auto"

/** What `handleCommandError` says and answers with. */
export type CommandErrorOptions = {
  /** What to say when the command was cancelled; a cancellation is an unexpected error without it. */
  abortMessage?: string
  /** Defaults to `"failed"`. */
  mode?: CommandErrorMode
}

const UNEXPECTED_MESSAGE = "Unexpected error; the command failed."

/** The error for a mistake in the command line. */
export function usageError(message: string): ToolError {
  return new ToolError("invalid_argument", message)
}

/** Writes one line on standard error, led by the program's name. */
export function printCommandError(io: CommandIo, message: string): void {
  io.stderr(`${PROJECT.cli}: ${message}\n`)
}

/**
 * Says a failure on standard error as one line and answers with the exit
 * code. An error that is not a `ToolError` or a cancellation is said
 * generically: no stack, no detail.
 */
export function handleCommandError(error: unknown, io: CommandIo, options: CommandErrorOptions = {}): number {
  if (isToolError(error)) {
    printCommandError(io, error.message)
    const { mode = "failed" } = options
    if (mode === "usage") return EXIT_USAGE
    if (mode === "auto" && error.code === "invalid_argument") return EXIT_USAGE
    return EXIT_FAILED
  }
  if (options.abortMessage !== undefined && isAbortError(error)) {
    printCommandError(io, options.abortMessage)
    return EXIT_FAILED
  }
  printCommandError(io, UNEXPECTED_MESSAGE)
  return EXIT_FAILED
}

/** An error with its message made safe for a terminal, since it can quote a path or what was typed. */
export function shownError(error: unknown): unknown {
  return isToolError(error) ? new ToolError(error.code, visible(error.message)) : error
}

function givenTwice(flag: string): ToolError {
  return usageError(`Option ${flag} is given twice.`)
}

/**
 * Takes the value flags, the switches and the list flags out of `argv` and
 * leaves the rest, for a parser that rejects what it does not know. A value or
 * list flag without a value, a switch with one, or a value flag or switch
 * given twice is a usage error.
 */
export function parseFlagArgs<V extends string = string, S extends string = string, L extends string = string>(
  argv: string[],
  spec: FlagParserSpec<V, S, L>,
): ParsedFlagArgs<V, S, L> {
  const values: Partial<Record<V, string>> = {}
  const switches = new Set<S>()
  const lists = Object.fromEntries((spec.lists ?? []).map((flag) => [flag, [] as string[]])) as Record<L, string[]>
  const rest: string[] = []
  const valueFlags = new Set<string>(spec.values)
  const switchFlags = new Set<string>(spec.switches)
  const listFlags = new Set<string>(spec.lists)

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    const equals = arg.indexOf("=")
    const flag = equals === -1 ? arg : arg.slice(0, equals)

    if (valueFlags.has(flag) || listFlags.has(flag)) {
      const value = equals === -1 ? argv[++i] : arg.slice(equals + 1)
      if (value === undefined || value === "" || (equals === -1 && value.startsWith("--"))) {
        throw usageError(`Option ${flag} needs a value.`)
      }
      if (listFlags.has(flag)) {
        lists[flag as L].push(value)
      } else {
        if (values[flag as V] !== undefined) throw givenTwice(flag)
        values[flag as V] = value
      }
    } else if (switchFlags.has(flag)) {
      if (equals !== -1) throw usageError(`Option ${flag} takes no value.`)
      if (switches.has(flag as S)) throw givenTwice(flag)
      switches.add(flag as S)
    } else {
      rest.push(arg)
    }
  }

  return { values, switches, lists, rest }
}

/**
 * The layout file for a command that has already taken `--layout-file` out of
 * its arguments: the flag's value when given, else the environment, else the
 * default, exactly as the tools get it. No other setting is read.
 */
export function resolveCommandLayoutFile(flagValue: string | undefined, io: CommandIo): string {
  const args = flagValue === undefined ? [] : [`${LAYOUT_FILE_FLAG}=${flagValue}`]
  return parseLayoutFileOnly(args, io.env, io.profile)
}
