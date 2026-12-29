import { AUDIENCES, DEFAULT_AUDIENCE, type Audience } from "../core/layout/audience"
import type { InitAnswers } from "../core/layout/init"
import { LAYOUT_FILE_FLAG, parseFlagArgs, resolveCommandLayoutFile, usageError } from "./command-args"
import type { CommandIo } from "./command-io"

const CHECK_FLAG = "--check"
export const ROOT_FLAG = "--root"
export const AREA_FLAG = "--area"
const INBOX_FLAG = "--inbox"
export const YES_FLAG = "--yes"

export type InitCommand = {
  file: string
  check: boolean
  yes: boolean
  root: string | undefined
  areas: InitAnswers["areas"]
  inbox: Audience | undefined
  /** The first flag given that only a new layout takes. */
  newLayoutFlag: string | undefined
}

export function asAudience(text: string): Audience | undefined {
  return AUDIENCES.find((audience) => audience === text)
}

function flagAudience(text: string, flag: string): Audience {
  const audience = asAudience(text)
  if (audience !== undefined) return audience
  throw usageError(`"${text}" in ${flag} is no audience; use ${AUDIENCES.join(", ")}.`)
}

/** `<name>[=<audience>]`: what follows the last "=" must be an audience, so that a misspelt one names no folder. */
function flagArea(value: string): InitAnswers["areas"][number] {
  const equals = value.lastIndexOf("=")
  if (equals === -1) return { name: value, audience: DEFAULT_AUDIENCE }
  return { name: value.slice(0, equals), audience: flagAudience(value.slice(equals + 1), AREA_FLAG) }
}

export function parseInitCommand(argv: string[], io: CommandIo): InitCommand {
  const { values, switches, lists, rest } = parseFlagArgs(argv, {
    values: [LAYOUT_FILE_FLAG, ROOT_FLAG, INBOX_FLAG],
    switches: [YES_FLAG, CHECK_FLAG],
    lists: [AREA_FLAG],
  })
  if (rest.length > 0) {
    const flags = [LAYOUT_FILE_FLAG, ROOT_FLAG, AREA_FLAG, INBOX_FLAG, YES_FLAG].join(", ")
    throw usageError(`Init accepts only ${flags} and ${CHECK_FLAG}.`)
  }
  const areas = lists[AREA_FLAG].map(flagArea)
  const inbox = values[INBOX_FLAG] === undefined ? undefined : flagAudience(values[INBOX_FLAG], INBOX_FLAG)
  const newLayoutFlag = [
    values[ROOT_FLAG] !== undefined && ROOT_FLAG,
    areas.length > 0 && AREA_FLAG,
    inbox !== undefined && INBOX_FLAG,
  ].find((flag) => flag !== false)
  const check = switches.has(CHECK_FLAG)
  const yes = switches.has(YES_FLAG)
  if (check && (yes || newLayoutFlag !== undefined)) {
    throw usageError(`Option ${CHECK_FLAG} takes no other option than ${LAYOUT_FILE_FLAG}.`)
  }
  const file = resolveCommandLayoutFile(values[LAYOUT_FILE_FLAG], io)
  return { file, check, yes, root: values[ROOT_FLAG], areas, inbox, newLayoutFlag }
}
