import type { OptionSpec } from "./core"

/** A number of days after which something is flagged. */
const FLAG_AFTER_DAYS: OptionSpec = { type: "number", integer: true, min: 1, max: 3650 }

/** What makes this package itself; a project made from the starter sets these once (the setup script does). */
export const PROJECT = {
  /** The plugin, MCP server and program name. */
  name: "desk-tools",
  /** The command line the Hermes plugin calls. */
  cli: "desk-tools-cli",
  /** The npm package, which a person runs the command line from with npx. */
  npmPackage: "@craftsamo/desk-tools",
  /** Every tool ID starts with `<toolPrefix>_`. */
  toolPrefix: "desk",
  /** Every setting's environment variable is `<envPrefix>_<SETTING>`. */
  envPrefix: "DESK_TOOLS",
  /** The toolsets, in the order `all` lists them. */
  toolsets: ["work", "filing", "trash", "projects", "people"] as readonly string[],
  /** The toolsets on when a setting names none. */
  defaultToolsets: ["work", "filing", "trash"] as readonly string[],
  /** The package's own settings, which the tools themselves read: each snake_case name and its type, with bounds when it needs them. */
  options: {
    layout_file: "path",
    clearance: "text",
    open_places: "list",
    draft_idle_days: FLAG_AFTER_DAYS,
    inbox_wait_days: FLAG_AFTER_DAYS,
    guide_max_chars: { type: "number", integer: true, min: 500, max: 100_000 },
    prompt_max_chars: { type: "number", integer: true, min: 300, max: 4000 },
  } as Readonly<Record<string, OptionSpec>>,
  /** The environment variables the tools read besides the settings, which Codex forwards to the server after them. One that holds a credential is also in the Hermes plugin's `SECRET_VARIABLES`. */
  toolVariables: ["XDG_CONFIG_HOME"] as readonly string[],
} as const
