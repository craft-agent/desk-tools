import { homedir } from "node:os"
import { isAbsolute, join } from "node:path"
import type { ToolOptions } from "../core"
import type { EntryProfile } from "./profile"

/** The name of the layout file setting among the package's own options. */
export const LAYOUT_FILE_OPTION = "layout_file"

const LAYOUT_FILE_NAME = "layout.json"

/** The environment a setting is read from. */
export type Environment = Record<string, string | undefined>

/** The home directory: `env.HOME` when absolute, else the user's. */
export function homeOf(env: Environment): string {
  return env.HOME !== undefined && isAbsolute(env.HOME) ? env.HOME : homedir()
}

/** The layout file when no setting names one: `<XDG_CONFIG_HOME>/<name>/layout.json` when that variable is absolute, else under `<home>/.config`. */
export function defaultLayoutFile(env: Environment, profile: EntryProfile): string {
  const config = env.XDG_CONFIG_HOME
  const configHome = config !== undefined && isAbsolute(config) ? config : join(homeOf(env), ".config")
  return join(configHome, profile.name, LAYOUT_FILE_NAME)
}

/**
 * Fills in the default `layout_file` when the profile declares the option and no
 * value is given. Creates nothing and looks at no file.
 */
export function withLayoutFile(options: ToolOptions, env: Environment, profile: EntryProfile): ToolOptions {
  const declared = profile.options !== undefined && LAYOUT_FILE_OPTION in profile.options
  if (!declared || options[LAYOUT_FILE_OPTION] !== undefined) return options
  return { ...options, [LAYOUT_FILE_OPTION]: defaultLayoutFile(env, profile) }
}
