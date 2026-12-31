import { realpathSync } from "node:fs"
import { isAbsolute, join, sep } from "node:path"
import type { ToolOptions } from "../core"
import { throwIfAborted } from "../core/abort"
import { openDesk } from "../core/layout/desk"
import { shellWord } from "../core/layout/refusal"
import { linksFolder } from "../core/links/order"
import {
  defaultServiceHost,
  installService,
  serviceStatus,
  serviceWorkingDirectory,
  uninstallService,
  type ServiceHost,
  type ServiceName,
  type ServiceSpec,
} from "../core/service/service"
import {
  missingServiceFiles,
  readServiceRecord,
  removeServiceRecord,
  writeServiceRecord,
  type ServiceRecordPaths,
} from "../core/service/service-record"
import { INIT_COMMAND } from "../entry/person-command"
import { parseOnlyOptions } from "../entry/settings"
import { visible } from "../entry/visible"
import { PROJECT } from "../project"
import { handleCommandError, LAYOUT_FILE_FLAG, shownError, usageError } from "./command-args"
import { EXIT_OK, type CommandIo } from "./command-io"
import { pickStableProgram } from "./service-program"
import { DESK_OPTIONS } from "./trash-args"

export const SERVICE_ID = "io.github.craft-agent.desk-tools"

/** The job the service runs, which names it beside the id. */
export const SERVICE_JOB = "links"

/** The name the macOS Login Items list shows for the agent, before `-<job>`. */
export const SERVICE_LAUNCHER = PROJECT.name

/** What names the service on disk, passed to uninstall. */
export const SERVICE_NAME: ServiceName = { id: SERVICE_ID, launcher: SERVICE_LAUNCHER }

const SERVICE_DESCRIPTION = "Puts the links to clones in order"

/** How long lies between two runs of the job. */
const EVERY_SECONDS = 600

/** The folder of npm's cache that `npx` runs a package from, which npm can clear. */
const NPX_CACHE_FOLDER = "_npx"

/** The name of the service record in the package's state folder. */
const RECORD_NAME = "service.json"

type ServiceAction = "install" | "uninstall" | "status"

type ServiceCommandArgs = {
  action: ServiceAction
  /** The desk's settings, for `install`; none for the others. */
  options: ToolOptions
}

function parseServiceArgs(argv: string[], io: CommandIo): ServiceCommandArgs {
  const args = argv[0] === "service" ? argv.slice(1) : argv
  const action = args[0]
  if (action !== "install" && action !== "uninstall" && action !== "status") {
    const given = action === undefined ? "No service command given" : `Unknown service command "${action}"`
    throw usageError(`${given}; use service install|uninstall|status.`)
  }

  const names = action === "install" ? DESK_OPTIONS : []
  return { action, options: parseOnlyOptions(names, args.slice(1), io.env, io.profile) }
}

function resolveSelf(self?: { program: string; script: string }): { program: string; script: string } {
  const program = self?.program ?? process.execPath
  let script = self?.script
  if (!script) {
    const raw = process.argv[1] ?? ""
    try {
      script = raw ? realpathSync(raw) : ""
    } catch {
      script = raw
    }
  }
  return { program, script }
}

/** `<XDG_STATE_HOME>/<name>` when that variable is absolute, else under `<home>/.local/state`. */
function recordPaths(env: CommandIo["env"], home: string): ServiceRecordPaths {
  const state = env.XDG_STATE_HOME
  const stateHome = state !== undefined && isAbsolute(state) ? state : join(home, ".local", "state")
  const dir = join(stateHome, PROJECT.name)
  return { dir, serviceRecord: join(dir, RECORD_NAME) }
}

/** The settings that the install resolved, as words that `links` and `service install` both take. */
function settingWords(options: ToolOptions): string[] {
  const settings = [
    [LAYOUT_FILE_FLAG, options.layout_file],
    ["--clearance", options.clearance],
    ["--open-places", options.open_places],
  ] as const
  const words: string[] = []
  for (const [flag, value] of settings) {
    if (value === undefined) continue
    const text = typeof value === "object" ? value.join(",") : String(value)
    // The command line takes a word that starts with "--" for a flag, unless it is joined to its own.
    if (text.startsWith("--")) words.push(`${flag}=${text}`)
    else words.push(flag, text)
  }
  return words
}

/** The command that installs the service with these settings, as a person pastes it into a shell. */
function installCommand(settings: readonly string[]): string {
  return visible([PROJECT.cli, "service", "install", ...settings.map(shellWord)].join(" "))
}

/**
 * Runs the `service` command to install, uninstall, or query the service that puts the links in order.
 */
export async function runServiceCommand(argv: string[], io: CommandIo): Promise<number> {
  const host: ServiceHost = io.serviceHost ?? defaultServiceHost()

  let parsed: ServiceCommandArgs
  try {
    parsed = parseServiceArgs(argv, io)
  } catch (error) {
    return handleCommandError(shownError(error), io, { mode: "usage" })
  }

  try {
    throwIfAborted(io.signal)
    // Refused here, as `links` would be, before anything is written.
    if (parsed.action === "install") {
      linksFolder(await openDesk({ options: parsed.options, signal: io.signal }, INIT_COMMAND))
    }
  } catch (error) {
    return handleCommandError(shownError(error), io, { mode: "auto", abortMessage: "Cancelled." })
  }

  try {
    const paths = recordPaths(io.env, host.home)

    if (parsed.action === "install") {
      const self = resolveSelf(io.self)
      const path = io.env.PATH ?? process.env.PATH ?? ""
      const picked = await pickStableProgram({
        program: self.program,
        version: io.self?.version ?? process.versions.node,
        path,
        home: host.home,
        cwd: serviceWorkingDirectory(host),
        volatileRoots: [io.env.TMPDIR ?? "", io.env.XDG_RUNTIME_DIR ?? ""],
      })
      const settings = settingWords(parsed.options)
      const spec: ServiceSpec = {
        id: SERVICE_ID,
        name: SERVICE_JOB,
        launcher: SERVICE_LAUNCHER,
        program: picked.program,
        args: [self.script, "links", "--quiet", ...settings],
        path,
        everySeconds: EVERY_SECONDS,
        description: SERVICE_DESCRIPTION,
      }

      // Removed first, so an install that fails part way leaves no record of an older program.
      await removeServiceRecord(paths)
      const result = await installService(spec, host)
      await writeServiceRecord(paths, { program: picked.program, script: self.script, settings })
      io.stdout(`Installed the service (${visible(result.file)}).\n`)
      if (result.log) {
        const log = visible(result.log)
        const logMsg = host.platform === "darwin" ? `Logs are written to: ${log}` : `View logs with: ${log}`
        io.stdout(`${logMsg}\n`)
      }
      io.stdout(`It puts the links in order at logon and every ${EVERY_SECONDS / 60} minutes.\n`)
      io.stdout("Install the service again after updating Node or this package, as it records both paths.\n")
      if (host.platform === "linux") {
        io.stdout('Run "loginctl enable-linger" to keep the service running while logged out.\n')
      }
      if (picked.versioned) {
        io.stderr(
          `Warning: the service runs Node at a path that holds its version (${visible(picked.program)}); removing that version stops the service. Install the service again after updating Node, or put a node at a path without the version first on PATH.\n`,
        )
      }
      if (self.script.split(sep).includes(NPX_CACHE_FOLDER)) {
        io.stderr(
          `Warning: the service runs a script in npm's cache for npx (${visible(self.script)}), which npm can clear. Install the package with "npm install --global ${PROJECT.npmPackage}", then the service again with: ${installCommand(settings)}\n`,
        )
      }
      return EXIT_OK
    }

    if (parsed.action === "uninstall") {
      await uninstallService(SERVICE_NAME, SERVICE_JOB, host)
      await removeServiceRecord(paths)
      io.stdout("Uninstalled the service. The links stay as they are.\n")
      return EXIT_OK
    }

    const status = await serviceStatus(SERVICE_ID, SERVICE_JOB, host)
    io.stdout("Links service:\n")
    io.stdout(`  Installed: ${status.installed ? "yes" : "no"}\n`)
    io.stdout(`  Scheduled: ${status.scheduled ? "yes" : "no"}\n`)
    if (status.lastExit !== undefined) {
      io.stdout(`  Last exit: ${status.lastExit}\n`)
    }
    io.stdout(`  File: ${visible(status.file)}\n`)
    if (status.log) {
      io.stdout(`  Log: ${visible(status.log)}\n`)
    }

    const record = readServiceRecord(paths)
    if (record) {
      io.stdout(`  Program: ${visible(record.program)}\n`)
      io.stdout(`  Script: ${visible(record.script)}\n`)
      const settings = record.settings ?? []
      if (settings.length > 0) {
        io.stdout(`  Settings: ${visible(settings.map(shellWord).join(" "))}\n`)
      }
      const missing = missingServiceFiles(record)
      for (const name of missing) {
        io.stdout(`  Missing: ${visible(record[name])}\n`)
      }
      if (missing.length > 0) {
        io.stdout(
          `The ${missing.join(" and ")} it was installed with ${missing.length > 1 ? "are" : "is"} gone, as after updating Node or this package; install it again with: ${installCommand(settings)}\n`,
        )
      }
    }
    return EXIT_OK
  } catch (error) {
    return handleCommandError(shownError(error), io, { abortMessage: "Cancelled." })
  }
}
