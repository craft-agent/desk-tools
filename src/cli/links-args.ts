import type { ToolOptions } from "../core"
import type { LinksArgs } from "../core/links/order"
import { parseOnlyOptions } from "../entry/settings"
import { parseFlagArgs } from "./command-args"
import type { CommandIo } from "./command-io"
import { CHECK_FLAG, DESK_OPTIONS, PROJECT_FLAG } from "./trash-args"

export const QUIET_FLAG = "--quiet"

export type LinksCommand = { args: LinksArgs; quiet: boolean; options: ToolOptions }

export function parseLinksCommand(argv: string[], io: CommandIo): LinksCommand {
  const { values, switches, rest } = parseFlagArgs(argv, {
    values: [PROJECT_FLAG],
    switches: [CHECK_FLAG, QUIET_FLAG],
  })
  const project = values[PROJECT_FLAG]
  return {
    args: { ...(project !== undefined && { project }), check: switches.has(CHECK_FLAG) },
    quiet: switches.has(QUIET_FLAG),
    options: parseOnlyOptions(DESK_OPTIONS, rest, io.env, io.profile),
  }
}
