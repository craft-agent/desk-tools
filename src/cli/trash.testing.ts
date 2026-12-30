import type { CommandIo } from "./command-io"
import { runTrashCommand } from "./trash"

/** An answer to the question, or what to do while it is open before answering it. */
export type Answer = string | undefined | (() => Promise<string>)

export type TrashRun = { code: number; stdout: string; stderr: string; asked: string[] }

export type TrashSetup = {
  answer?: Answer
  /** Whether a person sits at a terminal; they do unless this says otherwise. */
  terminal?: boolean
  signal?: AbortSignal
  /** Empty unless given, so that no setting of the person running the tests is read. */
  env?: CommandIo["env"]
  /** Told of every line of progress, as it is written. */
  onProgress?: (text: string) => void
}

/** Runs `trash` with these arguments, as the command line does. */
export async function trash(
  argv: string[],
  { answer, terminal = true, signal, env = {}, onProgress }: TrashSetup = {},
): Promise<TrashRun> {
  const run: TrashRun = { code: 0, stdout: "", stderr: "", asked: [] }
  const io: CommandIo = {
    env,
    isTerminal: terminal,
    signal,
    stdout: (text) => (run.stdout += text),
    stderr: (text) => {
      run.stderr += text
      onProgress?.(text)
    },
    readLine: async (prompt) => {
      run.asked.push(prompt)
      return typeof answer === "function" ? answer() : answer
    },
  }
  run.code = await runTrashCommand(argv, io)
  return run
}
