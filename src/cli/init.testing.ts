import { lstat, mkdir, readdir, readFile, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { temporaryFolder } from "../core/layout/load.testing"
import { PROJECT } from "../project"
import type { CommandIo } from "./command-io"
import { runInitCommand } from "./init"

/** What a run that changed nothing ends with. */
export const NOTHING = `${PROJECT.cli}: Nothing was changed.\n`

/** An answer to a question, or what to do while the question is open before answering it. */
export type Answer = string | (() => Promise<string>)

export type InitRun = { code: number; stdout: string; stderr: string; asked: string[] }

export type InitSetup = {
  /** Given in order; after the last one, input has ended. */
  answers?: Answer[]
  /** Whether a person sits at a terminal; they do unless this says otherwise. */
  terminal?: boolean
  signal?: AbortSignal
  /** Empty unless given, so that no setting of the person running the tests is read. */
  env?: CommandIo["env"]
}

export async function init(
  argv: string[],
  { answers = [], terminal = true, signal, env = {} }: InitSetup = {},
): Promise<InitRun> {
  const left = [...answers]
  const run: InitRun = { code: 0, stdout: "", stderr: "", asked: [] }
  const io: CommandIo = {
    env,
    isTerminal: terminal,
    signal,
    stdout: (text) => (run.stdout += text),
    stderr: (text) => (run.stderr += text),
    readLine: async (prompt) => {
      run.asked.push(prompt)
      const answer = left.shift()
      return typeof answer === "function" ? answer() : answer
    },
  }
  run.code = await runInitCommand(argv, io)
  return run
}

/** A folder of its own with the paths of a desk and of a layout file in it, neither of which is there. */
export async function place(): Promise<{ folder: string; root: string; file: string; flags: string[] }> {
  const folder = await temporaryFolder()
  const file = join(folder, "config", "layout.json")
  return { folder, root: join(folder, "Desk"), file, flags: ["--layout-file", file] }
}

/** A place with a layout a person wrote, and these folders in it; a string is written as it is. */
export async function written(content: (root: string) => unknown, ...folders: string[]) {
  const made = await place()
  await mkdir(dirname(made.file))
  const value = content(made.root)
  await writeFile(made.file, typeof value === "string" ? value : JSON.stringify(value))
  for (const folder of folders) await mkdir(join(made.folder, folder), { recursive: true })
  return made
}

/** Every entry below a folder with its mode, the time of its last change and, for a file, its text. */
export async function snapshot(folder: string): Promise<string[]> {
  const entries: string[] = []
  for (const name of (await readdir(folder)).sort()) {
    const path = join(folder, name)
    const stats = await lstat(path, { bigint: true })
    const text = stats.isFile() ? await readFile(path, "utf8") : ""
    entries.push(`${path} ${stats.mode} ${stats.mtimeNs} ${text}`)
    if (stats.isDirectory()) entries.push(...(await snapshot(path)))
  }
  return entries
}
