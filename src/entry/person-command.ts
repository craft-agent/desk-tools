import { layoutCommand, shellWord } from "../core/layout/refusal"
import { PROJECT } from "../project"
import { defaultLayoutFile, type Environment } from "./layout-file"
import { PROJECT_PROFILE } from "./profile"

/** The release this code was built as; the source run unbuilt is none. */
const VERSION = typeof __VERSION__ === "string" ? __VERSION__ : undefined

/**
 * The command line as a person runs it. It goes through npx, since a plugin
 * install puts no program on the person's PATH, and names the release, since
 * npx would else run whatever version its cache holds.
 */
const PROGRAM = `npx -y -p ${PROJECT.npmPackage}${VERSION === undefined ? "" : `@${VERSION}`} ${PROJECT.cli}`

/** The command a person runs to make the desk's layout. */
export const INIT_COMMAND = `${PROGRAM} init`

/** The command a person runs to delete what lies in the trashes of the desk that a layout file describes. */
export function trashEmptyCommand(layoutFile: string, env: Environment = process.env): string {
  const command = `${PROGRAM} trash empty`
  return layoutFile === defaultLayoutFile(env, PROJECT_PROFILE) ? command : layoutCommand(command, layoutFile)
}

/**
 * The same command with the clearance without which it leaves the trash of the
 * records of people alone; with `person`, for the versions of that record only.
 */
export function peopleEmptyCommand(layoutFile: string, person?: string, env: Environment = process.env): string {
  const command = `${trashEmptyCommand(layoutFile, env)} --clearance restricted`
  if (person === undefined) return command
  // The command line takes a word that starts with "--" for a flag, unless it is joined to its own.
  return `${command} --person${person.startsWith("--") ? "=" : " "}${shellWord(person)}`
}
