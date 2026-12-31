import { describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { mkdtemp, readFile, rm, stat } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  buildSystemdTimer,
  buildSystemdUnit,
  installSystemdService,
  quoteSystemdArg,
  systemdServiceStatus,
  uninstallSystemdService,
} from "./service-systemd"
import type { ServiceHost, ServiceSpec } from "./service-types"
import type { ExecResult } from "../exec"

const UNIT = "io-github-example-tools-tidy.service"
const TIMER = "io-github-example-tools-tidy.timer"

const SPEC: ServiceSpec = {
  id: "io.github.example.tools",
  name: "tidy",
  program: "/bin/node",
  args: ["cli.js", "tidy"],
  path: "/bin",
  launcher: "example-tools",
  everySeconds: 300,
  description: "Tidies the example",
}

function createFakeHost(
  home: string,
  overrides: Partial<ServiceHost> = {},
): {
  host: ServiceHost
  calls: string[][]
} {
  const calls: string[][] = []
  const customRun = overrides.run
  const host: ServiceHost = {
    platform: "linux",
    home,
    uid: 1000,
    env: { PATH: "/usr/bin:/bin", XDG_CONFIG_HOME: join(home, ".config") },
    ...overrides,
    run: async (argv: string[]): Promise<ExecResult> => {
      calls.push(argv)
      if (customRun) return customRun(argv)
      return { code: 0, stdout: "", stderr: "" }
    },
  }
  return { host, calls }
}

describe("service-systemd", () => {
  test("quoteSystemdArg escapes backslashes, double quotes, percent, and dollar signs", () => {
    expect(quoteSystemdArg('C:\\Path\\To "file" %u $VAR')).toBe('"C:\\\\Path\\\\To \\"file\\" %%u $$VAR"')
  })

  test("buildSystemdUnit is a oneshot unit with a quoted ExecStart that is not enabled itself", () => {
    const spec: ServiceSpec = {
      ...SPEC,
      program: "/usr/local/bin/node",
      args: ["/opt/example/cli.js", "tidy", "--in", "shed", "$100", "%h"],
      path: "/usr/local/bin:/usr/bin",
    }

    expect(buildSystemdUnit(spec)).toBe(`[Unit]
Description=Tidies the example

[Service]
Type=oneshot
ExecStart="/usr/local/bin/node" "/opt/example/cli.js" "tidy" "--in" "shed" "$$100" "%%h"
Environment="PATH=/usr/local/bin:/usr/bin"
`)
  })

  test("buildSystemdTimer runs the unit at once and then every so often", () => {
    expect(buildSystemdTimer(SPEC)).toBe(`[Unit]
Description=Tidies the example

[Timer]
OnActiveSec=0
OnUnitActiveSec=300s

[Install]
WantedBy=timers.target
`)
  })

  test("buildSystemdUnit escapes percent signs in Environment PATH so specifiers are not expanded", () => {
    const unit = buildSystemdUnit({ ...SPEC, path: "/usr/bin:/home/%u/bin:%h" })
    expect(unit).toContain('Environment="PATH=/usr/bin:/home/%%u/bin:%%h"')
  })

  test("refuses control characters in program, args, PATH, or description", async () => {
    // Control character in program
    expect(() => buildSystemdUnit({ ...SPEC, program: "/bin/no\nde" })).toThrow(
      "Control characters are not allowed in the program.",
    )

    // Control character in argument
    expect(() => buildSystemdUnit({ ...SPEC, args: ["tidy", "arg\x1fbad"] })).toThrow(
      "Control characters are not allowed in an argument.",
    )

    // Control character in PATH
    expect(() => buildSystemdUnit({ ...SPEC, path: "/bin:\t/usr/bin" })).toThrow(
      "Control characters are not allowed in PATH.",
    )

    expect(() => buildSystemdTimer({ ...SPEC, description: "Tidy\nOnBootSec=1" })).toThrow(
      "Control characters are not allowed in the description.",
    )

    // In installSystemdService
    const dir = await mkdtemp(join(tmpdir(), "service-"))
    try {
      const { host } = createFakeHost(dir)
      const error = await installSystemdService({ ...SPEC, path: "/bin\0" }, host).catch((e: unknown) => e)
      expect((error as { code: string }).code).toBe("invalid_argument")
      expect((error as Error).message).toContain("PATH")
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test("installSystemdService writes both files 0644, then enables and starts the timer alone", async () => {
    const dir = await mkdtemp(join(tmpdir(), "service-"))
    try {
      const { host, calls } = createFakeHost(dir)

      const result = await installSystemdService(SPEC, host)

      const unitDir = join(dir, ".config/systemd/user")
      expect(result.file).toBe(join(unitDir, TIMER))
      expect(result.log).toBe(`journalctl --user -u ${UNIT}`)
      expect(await readFile(join(unitDir, UNIT), "utf8")).toBe(buildSystemdUnit(SPEC))
      expect(await readFile(join(unitDir, TIMER), "utf8")).toBe(buildSystemdTimer(SPEC))
      expect((await stat(join(unitDir, UNIT))).mode & 0o777).toBe(0o644)
      expect((await stat(join(unitDir, TIMER))).mode & 0o777).toBe(0o644)

      expect(calls).toEqual([
        ["systemctl", "--user", "is-active", TIMER],
        ["systemctl", "--user", "daemon-reload"],
        ["systemctl", "--user", "enable", "--now", TIMER],
      ])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test("a second install writes what is new and restarts the timer", async () => {
    const dir = await mkdtemp(join(tmpdir(), "service-"))
    try {
      let active = false
      const { host, calls } = createFakeHost(dir, {
        run: async (argv: string[]) => {
          if (argv[2] === "enable") active = true
          if (argv[2] === "is-active" && active) return { code: 0, stdout: "active\n", stderr: "" }
          if (argv[2] === "is-active") return { code: 3, stdout: "inactive\n", stderr: "" }
          return { code: 0, stdout: "", stderr: "" }
        },
      })

      await installSystemdService(SPEC, host)
      calls.length = 0
      const { file } = await installSystemdService({ ...SPEC, args: ["cli.js", "tidy", "--all"] }, host)

      expect(calls).toEqual([
        ["systemctl", "--user", "is-active", TIMER],
        ["systemctl", "--user", "daemon-reload"],
        ["systemctl", "--user", "enable", "--now", TIMER],
        ["systemctl", "--user", "restart", TIMER],
      ])
      expect(await readFile(join(file, "..", UNIT), "utf8")).toContain('"--all"')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test("uninstallSystemdService disables the timer, deletes both files, and reloads daemon", async () => {
    const dir = await mkdtemp(join(tmpdir(), "service-"))
    try {
      await installSystemdService(SPEC, createFakeHost(dir).host)
      const { host, calls } = createFakeHost(dir)

      await uninstallSystemdService(SPEC.id, SPEC.name, host)

      expect(existsSync(join(dir, ".config/systemd/user", UNIT))).toBe(false)
      expect(existsSync(join(dir, ".config/systemd/user", TIMER))).toBe(false)
      expect(calls).toEqual([
        ["systemctl", "--user", "disable", "--now", TIMER],
        ["systemctl", "--user", "daemon-reload"],
      ])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test("uninstallSystemdService succeeds when nothing is installed", async () => {
    const dir = await mkdtemp(join(tmpdir(), "service-"))
    try {
      const { host } = createFakeHost(dir, {
        run: async (argv: string[]) => {
          if (argv[2] === "disable") {
            return { code: 1, stdout: "", stderr: `Failed to disable unit: Unit file ${TIMER} does not exist.` }
          }
          return { code: 0, stdout: "", stderr: "" }
        },
      })

      await uninstallSystemdService(SPEC.id, SPEC.name, host)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test("systemdServiceStatus says whether the timer is active and how the last run ended", async () => {
    const dir = await mkdtemp(join(tmpdir(), "service-"))
    try {
      const answering = (timer: string, show: string) =>
        createFakeHost(dir, {
          run: async (argv: string[]) => {
            if (argv[2] === "is-active") return { code: timer === "active" ? 0 : 3, stdout: `${timer}\n`, stderr: "" }
            return { code: 0, stdout: show, stderr: "" }
          },
        }).host

      const { host } = createFakeHost(dir)
      const notInstalled = await systemdServiceStatus(SPEC.id, SPEC.name, host)
      expect(notInstalled.installed).toBe(false)
      expect(notInstalled.scheduled).toBe(false)

      await installSystemdService(SPEC, host)

      const fresh = await systemdServiceStatus(
        SPEC.id,
        SPEC.name,
        answering("active", "ExecMainStatus=0\nExecMainExitTimestampMonotonic=0\n"),
      )
      expect(fresh).toMatchObject({ installed: true, scheduled: true })
      expect(fresh.lastExit).toBeUndefined()
      expect(fresh.file).toBe(join(dir, ".config/systemd/user", TIMER))

      const failed = await systemdServiceStatus(
        SPEC.id,
        SPEC.name,
        answering("active", "ExecMainStatus=1\nExecMainExitTimestampMonotonic=81234567\n"),
      )
      expect(failed).toMatchObject({ installed: true, scheduled: true, lastExit: 1 })

      const stopped = await systemdServiceStatus(
        SPEC.id,
        SPEC.name,
        answering("inactive", "ExecMainStatus=0\nExecMainExitTimestampMonotonic=81234567\n"),
      )
      expect(stopped).toMatchObject({ installed: true, scheduled: false, lastExit: 0 })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
