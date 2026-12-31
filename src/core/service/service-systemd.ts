import { chmod, mkdir, stat, unlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import {
  checkServiceSpecControlChars,
  mapProgramError,
  type ServiceHost,
  type ServiceSpec,
  type ServiceStatus,
} from "./service-types"
import type { ExecResult } from "../exec"

/** Quotes an argument for systemd ExecStart escaping `\`, `"`, `%` as `%%`, and `$` as `$$`. */
export function quoteSystemdArg(arg: string): string {
  const escaped = arg
    .replaceAll("\\", "\\\\")
    .replaceAll('"', '\\"')
    .replaceAll("%", "%%")
    .replaceAll("$", () => "$$")
  return `"${escaped}"`
}

/** Builds the systemd service unit file content; the timer starts it, so it has no `[Install]`. */
export function buildSystemdUnit(spec: ServiceSpec): string {
  checkServiceSpecControlChars(spec)
  const allArgs = [spec.program, ...spec.args]
  const execStart = allArgs.map(quoteSystemdArg).join(" ")
  const escapedPath = spec.path.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("%", "%%")

  return `[Unit]
Description=${spec.description}

[Service]
Type=oneshot
ExecStart=${execStart}
Environment="PATH=${escapedPath}"
`
}

/** Builds the systemd timer file content: it runs the unit when it starts and then every so often. */
export function buildSystemdTimer(spec: ServiceSpec): string {
  checkServiceSpecControlChars(spec)

  return `[Unit]
Description=${spec.description}

[Timer]
OnActiveSec=0
OnUnitActiveSec=${spec.everySeconds}s

[Install]
WantedBy=timers.target
`
}

function systemdPaths(id: string, name: string, host: ServiceHost) {
  const baseName = `${id.replaceAll(".", "-")}-${name}`
  const unitName = `${baseName}.service`
  const timerName = `${baseName}.timer`
  const configHome = host.env.XDG_CONFIG_HOME || join(host.home, ".config")
  const unitDir = join(configHome, "systemd", "user")
  const unitPath = join(unitDir, unitName)
  const timerPath = join(unitDir, timerName)
  const log = `journalctl --user -u ${unitName}`
  return { unitName, timerName, unitDir, unitPath, timerPath, log }
}

function isSystemdNotLoaded(result: ExecResult): boolean {
  if (result.code === 0) return true
  const text = `${result.stderr} ${result.stdout}`.toLowerCase()
  return (
    text.includes("not loaded") ||
    text.includes("does not exist") ||
    text.includes("not found") ||
    text.includes("no such") ||
    text.includes("not active")
  )
}

async function isSystemdActive(unitName: string, host: ServiceHost): Promise<boolean> {
  const result = await host.run(["systemctl", "--user", "is-active", unitName])
  return result.code === 0 && result.stdout.trim() === "active"
}

async function writeUnitFile(path: string, content: string): Promise<void> {
  await writeFile(path, content, { encoding: "utf8", mode: 0o644 })
  await chmod(path, 0o644)
}

/** Installs, reloads, and enables the systemd user timer on Linux. */
export async function installSystemdService(
  spec: ServiceSpec,
  host: ServiceHost,
): Promise<{ file: string; log: string }> {
  checkServiceSpecControlChars(spec)
  const { timerName, unitDir, unitPath, timerPath, log } = systemdPaths(spec.id, spec.name, host)

  const wasActive = await isSystemdActive(timerName, host)

  const content = buildSystemdUnit(spec)
  const timer = buildSystemdTimer(spec)
  await mkdir(unitDir, { recursive: true, mode: 0o755 })
  await writeUnitFile(unitPath, content)
  await writeUnitFile(timerPath, timer)

  const reloadResult = await host.run(["systemctl", "--user", "daemon-reload"])
  if (reloadResult.code !== 0) {
    throw mapProgramError("systemctl", reloadResult)
  }

  const enableResult = await host.run(["systemctl", "--user", "enable", "--now", timerName])
  if (enableResult.code !== 0) {
    throw mapProgramError("systemctl", enableResult)
  }

  if (wasActive) {
    const restartResult = await host.run(["systemctl", "--user", "restart", timerName])
    if (restartResult.code !== 0) {
      throw mapProgramError("systemctl", restartResult)
    }
  }

  return { file: timerPath, log }
}

/** Disables the systemd user timer on Linux and deletes it with its unit. */
export async function uninstallSystemdService(id: string, name: string, host: ServiceHost): Promise<void> {
  const { timerName, unitPath, timerPath } = systemdPaths(id, name, host)

  const disableResult = await host.run(["systemctl", "--user", "disable", "--now", timerName])
  if (!isSystemdNotLoaded(disableResult)) {
    throw mapProgramError("systemctl", disableResult)
  }

  for (const path of [timerPath, unitPath]) {
    try {
      await unlink(path)
    } catch (err: unknown) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err
    }
  }

  const reloadResult = await host.run(["systemctl", "--user", "daemon-reload"])
  if (reloadResult.code !== 0) {
    throw mapProgramError("systemctl", reloadResult)
  }
}

/** Checks the systemd user timer status on Linux, and how its unit's last run ended. */
export async function systemdServiceStatus(id: string, name: string, host: ServiceHost): Promise<ServiceStatus> {
  const { unitName, timerName, timerPath, log } = systemdPaths(id, name, host)

  const isInstalled = await stat(timerPath)
    .then((s) => s.isFile())
    .catch(() => false)

  if (!isInstalled) {
    return { installed: false, scheduled: false, file: timerPath, log }
  }

  const scheduled = await isSystemdActive(timerName, host)

  const showResult = await host.run([
    "systemctl",
    "--user",
    "show",
    unitName,
    "-p",
    "ExecMainStatus",
    "-p",
    "ExecMainExitTimestampMonotonic",
  ])
  if (showResult.code !== 0) {
    throw mapProgramError("systemctl", showResult)
  }

  let exitStatus: number | undefined
  // ExecMainStatus reads 0 before there was a run too; only the time of an exit tells the two apart.
  let exited = false

  for (const line of showResult.stdout.split("\n")) {
    const equalIdx = line.indexOf("=")
    if (equalIdx === -1) continue
    const key = line.slice(0, equalIdx).trim()
    const value = line.slice(equalIdx + 1).trim()
    if (key === "ExecMainStatus") {
      const parsed = parseInt(value, 10)
      if (Number.isInteger(parsed)) exitStatus = parsed
    } else if (key === "ExecMainExitTimestampMonotonic") {
      exited = parseInt(value, 10) > 0
    }
  }

  const lastExit = exited ? exitStatus : undefined
  return { installed: true, scheduled, lastExit, file: timerPath, log }
}
