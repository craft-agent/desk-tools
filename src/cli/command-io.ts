import { createInterface } from "node:readline/promises"
import { isAbortError } from "../core"
import type { ServiceHost } from "../core/service/service"
import type { EntryProfile } from "../entry/profile"

/** The exit codes of a command: it did its work, the work failed, or the command line was wrong. */
export const EXIT_OK = 0
export const EXIT_FAILED = 1
export const EXIT_USAGE = 2

/** What a command of the command line needs from its surroundings; `main.ts` wires the process, a test supplies its own. */
export type CommandIo = {
  /** Where the `<envPrefix>_*` settings fall back to. */
  env: Record<string, string | undefined>
  /** The settings' environment prefix and the toolsets; defaults to this package's. */
  profile?: EntryProfile
  /** Receives what a command says to the person, or the JSON document a command answers with. */
  stdout(text: string): void
  /** Receives usage lines, errors, progress and the detail of unexpected errors. */
  stderr(text: string): void
  /** Where the tools are installed: never a call's working tree. */
  ownDir?: string
  /** Stops a running command when it aborts. */
  signal?: AbortSignal
  /** The time it is; defaults to the system's clock. */
  now?(): Date
  /** Whether a person sits at a terminal: standard input, output and error all are one. Defaults to the process's own. */
  isTerminal?: boolean
  /** Asks the person one question and reads the answer; `undefined` when there is none. Defaults to `defaultReadLine`. */
  readLine?(prompt: string): Promise<string | undefined>
  /**
   * The node binary and the CLI script to put in the service, and the version of that binary;
   * default `process.execPath`, the realpath of `process.argv[1]` and `process.versions.node`.
   */
  self?: { program: string; script: string; version?: string }
  /** Injectable service host for managing system services; defaults to the operating system host. */
  serviceHost?: ServiceHost
}

/** Whether a person sits at a terminal, as `io` says, else as the process's standard streams do. */
export function atTerminal(io: CommandIo): boolean {
  // Standard error too, which is where a question goes.
  return io.isTerminal ?? [process.stdin, process.stdout, process.stderr].every(({ isTTY }) => Boolean(isTTY))
}

/** Asks the person one question through `io.readLine`, else through `defaultReadLine`, which `io.signal` stops. */
export async function askLine(io: CommandIo, prompt: string): Promise<string | undefined> {
  return io.readLine ? io.readLine(prompt) : defaultReadLine(prompt, io.signal)
}

/**
 * Asks one question on the terminal and reads one line from standard input.
 * The prompt goes to standard error, so standard output stays for results.
 * Resolves to `undefined` when input ends or `signal` aborts, never hangs.
 */
export async function defaultReadLine(prompt: string, signal?: AbortSignal): Promise<string | undefined> {
  const rl = createInterface({ input: process.stdin, output: process.stderr })
  const ended = new Promise<undefined>((resolve) => rl.once("close", () => resolve(undefined)))
  try {
    return await Promise.race([rl.question(prompt, { signal }), ended])
  } catch (error) {
    if (isAbortError(error)) return undefined
    throw error
  } finally {
    rl.close()
  }
}
