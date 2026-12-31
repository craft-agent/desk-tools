import type { ToolOptions } from "../core"
import type { EmptyScope } from "../core/trash/empty"
import { LAYOUT_FILE_OPTION } from "../entry/layout-file"
import { parseOnlyOptions } from "../entry/settings"
import { PROJECT } from "../project"
import { parseFlagArgs, usageError } from "./command-args"
import type { CommandIo } from "./command-io"

export const CHECK_FLAG = "--check"
export const PROJECT_FLAG = "--project"
const NO_PROJECT_FLAG = "--no-project"
const OLDER_THAN_FLAG = "--older-than"
const PERSON_FLAG = "--person"
const PERSON_HELP = `${PERSON_FLAG} <record>: only the versions of this record of a person, by the name of its file; needs --clearance restricted.`
/** The settings that say which desk a command is about and how much of it the person sees. */
export const DESK_OPTIONS = [LAYOUT_FILE_OPTION, "clearance", "open_places"]
/** The most days that `--older-than` takes, as for the settings that give days. */
const MAX_DAYS = 3650

const FORM = `${PROJECT.cli} trash empty [${PROJECT_FLAG} <name> | ${NO_PROJECT_FLAG} | ${PERSON_FLAG} <record>] [${OLDER_THAN_FLAG} <days>] [${CHECK_FLAG}] [--layout-file <path>] [--clearance <audience>] [--open-places <places>]`

export type TrashCommand = { check: boolean; scope: EmptyScope; options: ToolOptions }

function days(text: string): number {
  const given = /^\d+$/.test(text) ? Number(text) : 0
  if (given >= 1 && given <= MAX_DAYS) return given
  throw usageError(`Option ${OLDER_THAN_FLAG} needs a whole number from 1 to ${MAX_DAYS}.`)
}

export function parseTrashCommand(argv: string[], io: CommandIo): TrashCommand {
  const [verb, ...given] = argv
  if (verb !== "empty") throw usageError(`The form is: ${FORM}\n${PERSON_HELP}`)
  const { values, switches, rest } = parseFlagArgs(given, {
    values: [PROJECT_FLAG, OLDER_THAN_FLAG, PERSON_FLAG],
    switches: [NO_PROJECT_FLAG, CHECK_FLAG],
  })
  const project = values[PROJECT_FLAG]
  const person = values[PERSON_FLAG]
  const noProject = switches.has(NO_PROJECT_FLAG)
  if (project !== undefined && noProject) throw usageError(`Give ${PROJECT_FLAG} or ${NO_PROJECT_FLAG}, not both.`)
  if (person !== undefined && (project !== undefined || noProject)) {
    throw usageError(`${PERSON_FLAG} goes without ${PROJECT_FLAG} and ${NO_PROJECT_FLAG}.`)
  }
  const older = values[OLDER_THAN_FLAG]
  return {
    check: switches.has(CHECK_FLAG),
    scope: {
      ...(project !== undefined && { project }),
      ...(noProject && { noProject }),
      ...(person !== undefined && { person }),
      ...(older !== undefined && { olderThan: days(older) }),
    },
    options: parseOnlyOptions(DESK_OPTIONS, rest, io.env, io.profile),
  }
}
