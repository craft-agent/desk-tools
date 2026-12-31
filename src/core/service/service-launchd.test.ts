import { describe, expect, test } from "bun:test"
import { lstat, mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import {
  buildLaunchdPlist,
  LAUNCHER_SCRIPT,
  installLaunchdService,
  launchdServiceStatus,
  uninstallLaunchdService,
  xmlEscape,
} from "./service-launchd"
import { createFakeHost, LAUNCHER, NOT_FOUND, SPEC } from "./service-launchd.testing"
import type { ServiceSpec } from "./service-types"

describe("service-launchd", () => {
  test("xmlEscape escapes special characters", () => {
    expect(xmlEscape("a & b < c > d \"e\" 'f'")).toBe("a &amp; b &lt; c &gt; d &quot;e&quot; &apos;f&apos;")
  })

  test("buildLaunchdPlist generates valid plist XML with required keys and escaped strings", () => {
    const spec: ServiceSpec = {
      ...SPEC,
      program: "/path/to/node",
      args: ["/path/to/cli.js", "tidy", "--in", "shed <test>", "--file", "/state & dir"],
      path: "/usr/local/bin:/usr/bin",
    }
    const logPath = "/Users/test/Library/Logs/io.github.example.tools/tidy.log"
    const launcherPath = "/Users/test/Library/Application Support/io.github.example.tools/example-tools-tidy"
    const xml = buildLaunchdPlist(spec, logPath, launcherPath)

    expect(xml).toContain(
      `<key>ProgramArguments</key>\n\t<array>\n\t\t<string>${launcherPath}</string>\n\t\t<string>/path/to/node</string>\n\t\t<string>/path/to/cli.js</string>\n\t\t<string>tidy</string>`,
    )
    expect(xml).toContain("<key>Label</key>\n\t<string>io.github.example.tools.tidy</string>")
    expect(xml).toContain("<string>shed &lt;test&gt;</string>")
    expect(xml).toContain("<string>/state &amp; dir</string>")
    expect(xml).toContain("<key>PATH</key>\n\t\t<string>/usr/local/bin:/usr/bin</string>")
    expect(xml).toContain("<key>RunAtLoad</key>\n\t<true/>")
    expect(xml).toContain("<key>StartInterval</key>\n\t<integer>300</integer>")
    expect(xml).toContain("<key>ProcessType</key>\n\t<string>Background</string>")
    expect(xml).toContain(`<key>StandardOutPath</key>\n\t<string>${logPath}</string>`)
    expect(xml).toContain(`<key>StandardErrorPath</key>\n\t<string>${logPath}</string>`)
    expect(xml).not.toContain("KeepAlive")
    expect(xml).not.toContain("ThrottleInterval")
  })

  test("refuses control characters in program, args, or PATH", async () => {
    const logPath = "/tmp/test.log"
    const launcherPath = "/tmp/example-tools-tidy"

    // Control character in program
    expect(() => buildLaunchdPlist({ ...SPEC, program: "/bin/no\nde" }, logPath, launcherPath)).toThrow(
      "Control characters are not allowed in the program.",
    )

    // Control character in argument
    expect(() => buildLaunchdPlist({ ...SPEC, args: ["tidy", "arg\x00bad"] }, logPath, launcherPath)).toThrow(
      "Control characters are not allowed in an argument.",
    )

    // Control character in PATH
    expect(() => buildLaunchdPlist({ ...SPEC, path: "/bin:\r/usr/bin" }, logPath, launcherPath)).toThrow(
      "Control characters are not allowed in PATH.",
    )

    // In installLaunchdService
    const dir = await mkdtemp(join(tmpdir(), "service-"))
    try {
      const { host } = createFakeHost(dir)
      const error = await installLaunchdService({ ...SPEC, program: "/bin/no\x7fde" }, host).catch((e: unknown) => e)
      expect((error as { code: string }).code).toBe("invalid_argument")
      expect((error as Error).message).toContain("the program")
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test("installLaunchdService creates directories with proper modes, writes plist 0644, and runs launchctl", async () => {
    const dir = await mkdtemp(join(tmpdir(), "service-"))
    try {
      const { host, calls } = createFakeHost(dir)

      const result = await installLaunchdService(SPEC, host)

      const expectedPlist = join(dir, "Library/LaunchAgents/io.github.example.tools.tidy.plist")
      const expectedLogDir = join(dir, "Library/Logs/io.github.example.tools")
      expect(result.file).toBe(expectedPlist)
      expect(result.log).toBe(join(expectedLogDir, "tidy.log"))

      const plistStat = await stat(expectedPlist)
      expect(plistStat.mode & 0o777).toBe(0o644)

      const logDirStat = await stat(expectedLogDir)
      expect(logDirStat.mode & 0o777).toBe(0o700)

      expect(calls).toEqual([
        ["launchctl", "bootout", "gui/501/io.github.example.tools.tidy"],
        ["launchctl", "print", "gui/501/io.github.example.tools.tidy"],
        ["launchctl", "bootstrap", "gui/501", expectedPlist],
      ])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  describe("launcher script", () => {
    const launcherRelative = `Library/Application Support/${SPEC.id}/${SPEC.launcher}-${SPEC.name}`

    test("installLaunchdService writes an executable launcher and lists it first in the plist", async () => {
      const dir = await mkdtemp(join(tmpdir(), "service-"))
      try {
        const { host } = createFakeHost(dir)
        const result = await installLaunchdService(SPEC, host)

        const launcherPath = join(dir, launcherRelative)
        expect(await readFile(launcherPath, "utf8")).toBe(LAUNCHER_SCRIPT)
        expect((await stat(launcherPath)).mode & 0o777).toBe(0o755)
        expect((await stat(dirname(launcherPath))).mode & 0o777).toBe(0o700)

        const plist = await readFile(result.file, "utf8")
        expect(plist).toContain(
          `<array>\n\t\t<string>${launcherPath}</string>\n\t\t<string>/bin/node</string>\n\t\t<string>cli.js</string>`,
        )
      } finally {
        await rm(dir, { recursive: true, force: true })
      }
    })

    test("installing again replaces the existing launcher", async () => {
      const dir = await mkdtemp(join(tmpdir(), "service-"))
      try {
        const { host } = createFakeHost(dir)
        await installLaunchdService(SPEC, host)
        await installLaunchdService(SPEC, host)

        expect(await readFile(join(dir, launcherRelative), "utf8")).toBe(LAUNCHER_SCRIPT)
        expect(await readdir(dirname(join(dir, launcherRelative)))).toEqual([`${SPEC.launcher}-${SPEC.name}`])
      } finally {
        await rm(dir, { recursive: true, force: true })
      }
    })

    test("a symlink at the launcher path is replaced, never followed", async () => {
      const dir = await mkdtemp(join(tmpdir(), "service-"))
      try {
        const { host } = createFakeHost(dir)
        const launcherPath = join(dir, launcherRelative)
        const target = join(dir, "target.txt")
        await writeFile(target, "keep me")
        await mkdir(dirname(launcherPath), { recursive: true })
        await symlink(target, launcherPath)

        await installLaunchdService(SPEC, host)

        expect(await readFile(target, "utf8")).toBe("keep me")
        expect((await lstat(launcherPath)).isFile()).toBe(true)
        expect(await readFile(launcherPath, "utf8")).toBe(LAUNCHER_SCRIPT)
      } finally {
        await rm(dir, { recursive: true, force: true })
      }
    })

    const service = { id: SPEC.id, launcher: SPEC.launcher }

    test("uninstalling deletes the launcher and its directory", async () => {
      const dir = await mkdtemp(join(tmpdir(), "service-"))
      try {
        const { host } = createFakeHost(dir)
        await installLaunchdService(SPEC, host)
        const launcherPath = join(dir, launcherRelative)

        await uninstallLaunchdService(service, SPEC.name, host)

        await expect(lstat(launcherPath)).rejects.toThrow()
        await expect(lstat(dirname(launcherPath))).rejects.toThrow()
      } finally {
        await rm(dir, { recursive: true, force: true })
      }
    })

    test("uninstalling one job keeps the launcher of another", async () => {
      const dir = await mkdtemp(join(tmpdir(), "service-"))
      try {
        const { host } = createFakeHost(dir)
        await installLaunchdService(SPEC, host)
        await installLaunchdService({ ...SPEC, name: "sweep" }, host)
        const launcherPath = join(dir, launcherRelative)
        const sweepPath = join(dirname(launcherPath), `${SPEC.launcher}-sweep`)

        await uninstallLaunchdService(service, SPEC.name, host)

        await expect(lstat(launcherPath)).rejects.toThrow()
        expect(await readFile(sweepPath, "utf8")).toBe(LAUNCHER_SCRIPT)
      } finally {
        await rm(dir, { recursive: true, force: true })
      }
    })

    test("a symlink at the launcher path is not followed when uninstalling", async () => {
      const dir = await mkdtemp(join(tmpdir(), "service-"))
      try {
        const { host } = createFakeHost(dir)
        const launcherPath = join(dir, launcherRelative)
        const target = join(dir, "target.txt")
        await writeFile(target, "keep me")
        await mkdir(dirname(launcherPath), { recursive: true })
        await symlink(target, launcherPath)

        await uninstallLaunchdService(service, SPEC.name, host)

        expect(await readFile(target, "utf8")).toBe("keep me")
        expect((await lstat(launcherPath)).isSymbolicLink()).toBe(true)
      } finally {
        await rm(dir, { recursive: true, force: true })
      }
    })

    test("an invalid launcher name is refused only after the agent is unloaded", async () => {
      const dir = await mkdtemp(join(tmpdir(), "service-"))
      try {
        const { host, calls } = createFakeHost(dir)
        const { file } = await installLaunchdService(SPEC, host)

        const error = await uninstallLaunchdService({ ...service, launcher: "../x" }, SPEC.name, host).catch(
          (e: unknown) => e,
        )

        expect((error as { code: string }).code).toBe("invalid_argument")
        expect(calls.at(-2)).toEqual(["launchctl", "bootout", `gui/501/${SPEC.id}.${SPEC.name}`])
        expect(calls.at(-1)).toEqual(["launchctl", "print", `gui/501/${SPEC.id}.${SPEC.name}`])
        await expect(lstat(file)).rejects.toThrow()
      } finally {
        await rm(dir, { recursive: true, force: true })
      }
    })

    test("refuses an invalid launcher name and writes nothing", async () => {
      for (const launcher of ["", "../x", "a/b", ".hidden"]) {
        const dir = await mkdtemp(join(tmpdir(), "service-"))
        try {
          const { host, calls } = createFakeHost(dir)
          const error = await installLaunchdService({ ...SPEC, launcher }, host).catch((e: unknown) => e)

          expect((error as { code: string }).code).toBe("invalid_argument")
          expect(await readdir(dir)).toEqual([])
          expect(calls).toEqual([])
        } finally {
          await rm(dir, { recursive: true, force: true })
        }
      }
    })
  })

  test("installLaunchdService ignores 'not loaded' during bootout but maps bootstrap failure to upstream_error", async () => {
    const dir = await mkdtemp(join(tmpdir(), "service-"))
    try {
      const { host } = createFakeHost(dir, {
        run: async (argv: string[]) => {
          if (argv[1] === "bootout") {
            return { code: 3, stdout: "", stderr: "Boot-out failed: 3: No such process" }
          }
          if (argv[1] === "bootstrap") {
            return { code: 1, stdout: "", stderr: "Bootstrap failed: permission denied" }
          }
          if (argv[1] === "print") return NOT_FOUND
          return { code: 0, stdout: "", stderr: "" }
        },
      })

      const error = await installLaunchdService(SPEC, host).catch((e: unknown) => e)
      expect((error as { code: string }).code).toBe("upstream_error")
      expect((error as Error).message).toBe("launchctl failed: Bootstrap failed: permission denied")
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test("uninstallLaunchdService unloads and deletes plist; not installed is fine", async () => {
    const dir = await mkdtemp(join(tmpdir(), "service-"))
    try {
      const { host, calls } = createFakeHost(dir, {
        run: async (argv: string[]) => {
          if (argv[1] === "bootout") {
            return { code: 1, stdout: "", stderr: "service is not loaded" }
          }
          if (argv[1] === "print") return NOT_FOUND
          return { code: 0, stdout: "", stderr: "" }
        },
      })

      // When plist does not exist, uninstalling should succeed without error
      await uninstallLaunchdService({ id: SPEC.id, launcher: LAUNCHER }, SPEC.name, host)
      expect(calls[0]).toEqual(["launchctl", "bootout", "gui/501/io.github.example.tools.tidy"])
      expect(await readdir(dir)).toEqual([])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test("launchdServiceStatus says whether the agent is scheduled and how its last run ended", async () => {
    const dir = await mkdtemp(join(tmpdir(), "service-"))
    try {
      const printing = (stdout: string) =>
        createFakeHost(dir, { run: async () => ({ code: 0, stdout, stderr: "" }) }).host

      // Not installed
      const { host } = createFakeHost(dir)
      const notInstalled = await launchdServiceStatus(SPEC.id, SPEC.name, host)
      expect(notInstalled.installed).toBe(false)
      expect(notInstalled.scheduled).toBe(false)

      // Install it
      await installLaunchdService(SPEC, host)

      // launchd does not know the agent
      const unloaded = await launchdServiceStatus(SPEC.id, SPEC.name, host)
      expect(unloaded).toMatchObject({ installed: true, scheduled: false })
      expect(unloaded.lastExit).toBeUndefined()

      // Scheduled, before the first run
      const fresh = await launchdServiceStatus(
        SPEC.id,
        SPEC.name,
        printing("state = not running\nlast exit code = (never exited)\n"),
      )
      expect(fresh).toMatchObject({ installed: true, scheduled: true })
      expect(fresh.lastExit).toBeUndefined()

      // Scheduled, after a run that failed
      const failed = await launchdServiceStatus(
        SPEC.id,
        SPEC.name,
        printing("state = not running\nlast exit code = 1\n"),
      )
      expect(failed).toMatchObject({ installed: true, scheduled: true, lastExit: 1 })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
