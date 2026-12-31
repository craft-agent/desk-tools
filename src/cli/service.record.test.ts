import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { chmod, mkdir, readFile, rm, stat, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { linksDesk } from "../core/links/links.testing"
import { removeTemporaryFolders, temporaryFolder } from "../core/layout/load.testing"
import type { ServiceHost } from "../core/service/service"
import { readServiceRecord, writeServiceRecord, type ServiceRecordPaths } from "../core/service/service-record"
import { PROJECT } from "../project"
import { EXIT_OK, type CommandIo } from "./command-io"
import { runServiceCommand, SERVICE_ID, SERVICE_JOB } from "./service"

const VERSION = "9.8.7"

function fakeHost(home: string, overrides: Partial<ServiceHost> = {}): ServiceHost {
  return {
    platform: "darwin",
    home,
    uid: 501,
    env: { PATH: "/bin" },
    sleep: async () => {},
    run: async (argv) =>
      argv[1] === "print"
        ? { code: 113, stdout: "", stderr: "Could not find service" }
        : { code: 0, stdout: "", stderr: "" },
    ...overrides,
  }
}

let home: string
let tools: string
let layout: string
let paths: ServiceRecordPaths

beforeEach(async () => {
  home = await temporaryFolder()
  tools = await temporaryFolder()
  layout = (await linksDesk()).file
  const dir = join(home, ".local", "state", PROJECT.name)
  paths = { dir, serviceRecord: join(dir, "service.json") }
})

afterEach(removeTemporaryFolders)

async function run(
  argv: string[],
  io: {
    env?: Record<string, string>
    self?: CommandIo["self"]
    serviceHost?: ServiceHost
  } = {},
) {
  let stdout = ""
  let stderr = ""
  const given = argv[0] === "install" ? [...argv, "--layout-file", layout] : argv
  const code = await runServiceCommand(given, {
    env: { HOME: home, ...io.env },
    stdout: (t) => (stdout += t),
    stderr: (t) => (stderr += t),
    serviceHost: io.serviceHost ?? fakeHost(home),
    self: io.self,
  })
  return { code, stdout, stderr }
}

async function makeFile(path: string, body = "", mode = 0o644): Promise<string> {
  await mkdir(join(path, ".."), { recursive: true })
  await writeFile(path, body)
  await chmod(path, mode)
  return path
}

async function versionedProgram(): Promise<string> {
  const program = join(tools, "rt", VERSION, "bin", "node")
  return makeFile(program, `#!/bin/sh\necho ${program}\n`, 0o755)
}

async function plistText(): Promise<string> {
  return readFile(join(home, "Library", "LaunchAgents", `${SERVICE_ID}.${SERVICE_JOB}.plist`), "utf8")
}

describe("CLI service record", () => {
  test("install writes the record with the program and script, mode 600", async () => {
    const script = await makeFile(join(tools, "cli.js"))
    const { code, stderr } = await run(["install"], { self: { program: "/bin/node", script } })

    expect(code).toBe(EXIT_OK)
    expect(stderr).toBe("")
    expect(readServiceRecord(paths)).toEqual({ program: "/bin/node", script, settings: ["--layout-file", layout] })
    expect((await stat(paths.serviceRecord)).mode & 0o777).toBe(0o600)
    expect((await stat(paths.dir)).mode & 0o777).toBe(0o700)
  })

  test("the record is under XDG_STATE_HOME when that is absolute", async () => {
    const script = await makeFile(join(tools, "cli.js"))
    const state = join(tools, "state")
    await run(["install"], { env: { XDG_STATE_HOME: state }, self: { program: "/bin/node", script } })

    const dir = join(state, PROJECT.name)
    expect(readServiceRecord({ dir, serviceRecord: join(dir, "service.json") })).not.toBeNull()
    expect(readServiceRecord(paths)).toBeNull()
  })

  test("install warns when the program path holds its version and no stable node exists", async () => {
    const program = await versionedProgram()
    const script = await makeFile(join(tools, "cli.js"))
    const { code, stdout, stderr } = await run(["install"], {
      env: { PATH: "" },
      self: { program, script, version: VERSION },
    })

    expect(code).toBe(EXIT_OK)
    expect(stdout).toContain("Install the service again after updating Node or this package, as it records both paths.")
    expect(stderr).toContain(`Warning: the service runs Node at a path that holds its version (${program});`)
    expect(readServiceRecord(paths)?.program).toBe(program)
    expect(await plistText()).toContain(`<string>${program}</string>`)
  })

  test("install records a node at a path without the version when it starts the same program", async () => {
    const program = await versionedProgram()
    const script = await makeFile(join(tools, "cli.js"))
    const binDir = join(tools, "stable")
    await mkdir(binDir)
    const link = join(binDir, "node")
    await symlink(program, link)

    const { code, stderr } = await run(["install"], {
      env: { PATH: binDir },
      self: { program, script, version: VERSION },
    })

    expect(code).toBe(EXIT_OK)
    expect(stderr).toBe("")
    expect(readServiceRecord(paths)?.program).toBe(link)
    expect(await plistText()).toContain(`<string>${link}</string>`)
  })

  test("install passes over a node under the temporary or runtime directory", async () => {
    const program = await versionedProgram()
    const script = await makeFile(join(tools, "cli.js"))
    const runtime = join(tools, "runtime")
    const binDir = join(runtime, "session", "bin")
    await mkdir(binDir, { recursive: true })
    await symlink(program, join(binDir, "node"))

    const envs: Record<string, string>[] = [{ XDG_RUNTIME_DIR: runtime }, { TMPDIR: runtime }]
    for (const env of envs) {
      const { code, stderr } = await run(["install"], {
        env: { PATH: binDir, ...env },
        self: { program, script, version: VERSION },
      })
      expect(code).toBe(EXIT_OK)
      expect(stderr).toContain("Warning: the service runs Node at a path that holds its version")
      expect(readServiceRecord(paths)?.program).toBe(program)
    }
  })

  test("an install that fails leaves no record of the earlier program", async () => {
    const script = await makeFile(join(tools, "cli.js"))
    await run(["install"], { self: { program: "/bin/node", script } })
    expect(readServiceRecord(paths)).not.toBeNull()

    const failing = fakeHost(home, { run: async () => ({ code: 1, stdout: "", stderr: "boom" }) })
    const { code } = await run(["install"], { self: { program: "/bin/node", script }, serviceHost: failing })

    expect(code).not.toBe(EXIT_OK)
    expect(readServiceRecord(paths)).toBeNull()
  })

  test("install does not warn when the program path does not hold the version", async () => {
    const script = await makeFile(join(tools, "cli.js"))
    const { stderr } = await run(["install"], { self: { program: "/bin/node", script, version: VERSION } })

    expect(stderr).toBe("")
  })

  test("uninstall deletes the record", async () => {
    const script = await makeFile(join(tools, "cli.js"))
    await run(["install"], { self: { program: "/bin/node", script } })
    expect(readServiceRecord(paths)).not.toBeNull()

    const { code } = await run(["uninstall"])

    expect(code).toBe(EXIT_OK)
    expect(await stat(paths.serviceRecord).catch(() => undefined)).toBeUndefined()
  })

  test("uninstall succeeds without a record", async () => {
    const { code, stdout } = await run(["uninstall"])

    expect(code).toBe(EXIT_OK)
    expect(stdout).toBe("Uninstalled the service. The links stay as they are.\n")
  })

  describe("status", () => {
    async function installWith(program: string, script: string): Promise<void> {
      await run(["install"], { self: { program, script } })
    }

    test("shows the program and script when both exist", async () => {
      const program = await makeFile(join(tools, "bin", "node"), "", 0o755)
      const script = await makeFile(join(tools, "cli.js"))
      await installWith(program, script)

      const { code, stdout } = await run(["status"])

      expect(code).toBe(EXIT_OK)
      expect(stdout).toContain(`  Program: ${program}\n`)
      expect(stdout).toContain(`  Script: ${script}\n  Settings: --layout-file ${layout}\n`)
      expect(stdout).not.toContain("Missing:")
      expect(stdout).not.toContain("gone")
    })

    test("names a missing program with the fix", async () => {
      const program = await makeFile(join(tools, "bin", "node"), "", 0o755)
      const script = await makeFile(join(tools, "cli.js"))
      await installWith(program, script)
      await rm(program)

      const { code, stdout } = await run(["status"])

      expect(code).toBe(EXIT_OK)
      expect(stdout).toContain(`  Missing: ${program}\n`)
      expect(stdout).not.toContain(`  Missing: ${script}\n`)
      expect(stdout).toContain(
        `The program it was installed with is gone, as after updating Node or this package; install it again with: ${PROJECT.cli} service install --layout-file ${layout}\n`,
      )
    })

    test("a record without settings gives no line of them, and the way back without", async () => {
      await writeServiceRecord(paths, { program: join(tools, "gone"), script: join(tools, "gone.js") })

      const { stdout } = await run(["status"])

      expect(stdout).not.toContain("Settings:")
      expect(stdout).toEndWith(`install it again with: ${PROJECT.cli} service install\n`)
    })

    test("marks what could forge a line in a setting", async () => {
      const settings = ["--open-places", "a\n  Installed: no"]
      await writeServiceRecord(paths, { program: join(tools, "gone"), script: join(tools, "gone.js"), settings })

      const { stdout } = await run(["status"])

      expect(stdout).toContain("  Settings: --open-places 'a<U+000A>  Installed: no'\n")
      expect(stdout).toEndWith(`service install --open-places 'a<U+000A>  Installed: no'\n`)
    })

    test("names a missing program and script", async () => {
      const program = await makeFile(join(tools, "bin", "node"), "", 0o755)
      const script = await makeFile(join(tools, "cli.js"))
      await installWith(program, script)
      await rm(program)
      await rm(script)

      const { stdout } = await run(["status"])

      expect(stdout).toContain(`  Missing: ${program}\n`)
      expect(stdout).toContain(`  Missing: ${script}\n`)
      expect(stdout).toContain(
        "The program and script it was installed with are gone, as after updating Node or this package;",
      )
    })

    test("prints none of these lines without a record", async () => {
      const { code, stdout } = await run(["status"])

      expect(code).toBe(EXIT_OK)
      expect(stdout).not.toContain("Program:")
      expect(stdout).not.toContain("Script:")
      expect(stdout).not.toContain("Settings:")
      expect(stdout).not.toContain("Missing:")
      expect(stdout).not.toContain("gone")
    })
  })
})
