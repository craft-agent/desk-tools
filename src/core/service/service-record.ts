import { chmod, mkdir, rename, unlink, writeFile } from "node:fs/promises"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"

/**
 * The absolute paths of the program the service runs and the script it runs, and
 * the words of the settings that the script is given.
 */
export type ServiceRecord = { program: string; script: string; settings?: string[] }

/** Where the service record lies: the file and the folder it is in. */
export type ServiceRecordPaths = { dir: string; serviceRecord: string }

/** Name of the staging file the record is written to before it is renamed into place. */
const STAGING_NAME = ".service.json.tmp"

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0
}

function isTexts(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string")
}

async function unlinkIfPresent(path: string): Promise<void> {
  try {
    await unlink(path)
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err
  }
}

/**
 * Writes the service record (mode 600) atomically: a staging file in the record's folder
 * is renamed over the record, so a reader never sees a partial file and a link at its path is replaced.
 * A folder that has to be made gets mode 700.
 */
export async function writeServiceRecord(paths: ServiceRecordPaths, record: ServiceRecord): Promise<void> {
  const made = await mkdir(paths.dir, { recursive: true, mode: 0o700 })
  if (made !== undefined) await chmod(paths.dir, 0o700)
  const staging = join(paths.dir, STAGING_NAME)
  await unlinkIfPresent(staging)
  const { program, script, settings } = record
  const body = `${JSON.stringify({ program, script, settings })}\n`
  await writeFile(staging, body, { encoding: "utf8", mode: 0o600, flag: "wx" })
  await chmod(staging, 0o600)
  await rename(staging, paths.serviceRecord)
}

/**
 * The service record, or `null` when the file is missing, unreadable, not JSON,
 * or `program` or `script` is not a non-empty string. `settings` that are no list
 * of texts are left out. Never throws for those cases.
 */
export function readServiceRecord(paths: ServiceRecordPaths): ServiceRecord | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(readFileSync(paths.serviceRecord, "utf8"))
  } catch {
    return null
  }
  if (typeof parsed !== "object" || parsed === null) return null
  const { program, script, settings } = parsed as Record<string, unknown>
  if (!isNonEmptyString(program) || !isNonEmptyString(script)) return null
  return { program, script, ...(isTexts(settings) && { settings }) }
}

/** Deletes the service record; a missing file is not an error. */
export async function removeServiceRecord(paths: ServiceRecordPaths): Promise<void> {
  await unlinkIfPresent(paths.serviceRecord)
}

/**
 * Which of the record's paths no longer exist; `[]` when both do.
 * Links are followed, so a dangling link counts as missing.
 */
export function missingServiceFiles(record: ServiceRecord): Array<"program" | "script"> {
  const missing: Array<"program" | "script"> = []
  if (!existsSync(record.program)) missing.push("program")
  if (!existsSync(record.script)) missing.push("script")
  return missing
}
