import { afterEach, describe, expect, test } from "bun:test"
import { readdir, readFile, stat } from "node:fs/promises"
import { join } from "node:path"
import { cloneOf, contents, linksDesk } from "../core/links/links.testing"
import { removeTemporaryFolders, temporaryFolder } from "../core/layout/load.testing"
import type { ServiceHost } from "../core/service/service"
import { PROJECT_PROFILE } from "../entry/profile"
import { PROJECT } from "../project"
import { EXIT_FAILED, EXIT_OK, EXIT_USAGE } from "./command-io"
import { runServiceCommand, SERVICE_ID, SERVICE_JOB, SERVICE_LAUNCHER } from "./service"
import { cli } from "./testing"

afterEach(removeTemporaryFolders)

const SELF = { program: "/bin/node", script: "/bin/cli.js" }

const PLIST = `Library/LaunchAgents/${SERVICE_ID}.${SERVICE_JOB}.plist`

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

async function run(argv: string[], host: ServiceHost, io: { env?: Record<string, string>; self?: typeof SELF } = {}) {
  let stdout = ""
  let stderr = ""
  const code = await runServiceCommand(argv, {
    env: { HOME: host.home, ...io.env },
    stdout: (t) => (stdout += t),
    stderr: (t) => (stderr += t),
    serviceHost: host,
    self: io.self ?? SELF,
  })
  return { code, stdout, stderr }
}

/** The arguments that the installed agent gives the script. */
async function recordedArgs(home: string): Promise<string[]> {
  const plist = await readFile(join(home, PLIST), "utf8")
  const array = plist.slice(plist.indexOf("<array>"), plist.indexOf("</array>"))
  const strings = [...array.matchAll(/<string>(.*)<\/string>/g)].map((match) => match[1]!)
  return strings.slice(strings.indexOf(SELF.script) + 1)
}

describe("CLI service", () => {
  test("installs an agent that runs links with the layout file at logon and every 10 minutes", async () => {
    const home = await temporaryFolder()
    const { file } = await linksDesk()

    const { code, stdout, stderr } = await run(["install", "--layout-file", file], fakeHost(home))

    expect(code).toBe(EXIT_OK)
    expect(stderr).toBe("")
    expect(stdout).toBe(
      [
        `Installed the service (${join(home, PLIST)}).`,
        `Logs are written to: ${join(home, "Library", "Logs", SERVICE_ID, "links.log")}`,
        "It puts the links in order at logon and every 10 minutes.",
        "Install the service again after updating Node or this package, as it records both paths.",
        "",
      ].join("\n"),
    )
    const plist = await readFile(join(home, PLIST), "utf8")
    const launcherPath = join(home, "Library", "Application Support", SERVICE_ID, `${SERVICE_LAUNCHER}-links`)
    expect(plist).toContain(
      `<array>\n\t\t<string>${launcherPath}</string>\n\t\t<string>/bin/node</string>\n\t\t<string>/bin/cli.js</string>`,
    )
    expect(plist).toContain("<key>StartInterval</key>\n\t<integer>600</integer>")
    expect(await recordedArgs(home)).toEqual(["links", "--quiet", "--layout-file", file])
  })

  test("records what the environment's settings say, so that the recorded command does the same", async () => {
    const home = await temporaryFolder()
    const areas = [{ name: "Projects" }, { name: "--Odd", audience: "restricted" }]
    const { file, code: clones, folderOf } = await linksDesk(undefined, { areas })
    const shop = await cloneOf(clones, "shop", "acme/shop")
    const env = {
      DESK_TOOLS_LAYOUT_FILE: file,
      DESK_TOOLS_CLEARANCE: "restricted",
      DESK_TOOLS_OPEN_PLACES: "--Odd, Projects",
    }

    const installed = await run(["install"], fakeHost(home), { env })

    expect(installed.code).toBe(EXIT_OK)
    const args = await recordedArgs(home)
    expect(args).toEqual([
      "links",
      "--quiet",
      "--layout-file",
      file,
      "--clearance",
      "restricted",
      "--open-places=--Odd,Projects",
    ])
    const links = await cli(args, "", { env: {}, profile: PROJECT_PROFILE })
    expect(links.code).toBe(0)
    expect(await contents(folderOf())).toEqual({ shop: `-> ${shop}` })
  })

  test("status gives the settings as a shell reads them, and install takes them back", async () => {
    const home = await temporaryFolder()
    const areas = [{ name: "Projects" }, { name: "--Odd" }, { name: "Old Things" }]
    const { file } = await linksDesk(undefined, { areas })
    const host = fakeHost(home)
    const env = { DESK_TOOLS_OPEN_PLACES: "--Odd,Old Things" }
    await run(["install", "--layout-file", file], host, { env })
    const installed = await recordedArgs(home)

    const { stdout } = await run(["status"], host)

    const words = `--layout-file ${file} '--open-places=--Odd,Old Things'`
    expect(stdout).toContain(`  Settings: ${words}\n`)
    expect(stdout).toEndWith(`install it again with: ${PROJECT.cli} service install ${words}\n`)

    const again = await run(["install", "--layout-file", file, "--open-places=--Odd,Old Things"], host)

    expect(again.code).toBe(EXIT_OK)
    expect(await recordedArgs(home)).toEqual(installed)
  })

  test.each<[string, Record<string, unknown>, string]>([
    ["names no folder for links", { clone_links: undefined }, "The layout names no folder for links to clones."],
    ["names none for records", { records: undefined }, "The layout names no folder for records"],
  ])("refuses install where the layout %s, and writes nothing", async (_, changes, said) => {
    const home = await temporaryFolder()
    const { file } = await linksDesk({ "Projects/Acme": null }, { changes })
    const calls: string[][] = []
    const host = fakeHost(home, {
      run: async (argv) => {
        calls.push(argv)
        return { code: 0, stdout: "", stderr: "" }
      },
    })

    const { code, stdout, stderr } = await run(["install", "--layout-file", file], host)

    expect([code, stdout]).toEqual([EXIT_USAGE, ""])
    expect(stderr).toStartWith(`${PROJECT.cli}: ${said}`)
    expect(await readdir(home)).toEqual([])
    expect(calls).toEqual([])
  })

  test("refuses install without a layout, and writes nothing", async () => {
    const home = await temporaryFolder()

    const { code, stdout, stderr } = await run(["install"], fakeHost(home))

    expect([code, stdout]).toEqual([EXIT_FAILED, ""])
    expect(stderr).toContain(join(home, ".config", "desk-tools", "layout.json"))
    expect(await readdir(home)).toEqual([])
  })

  test("refuses other platforms, and writes nothing", async () => {
    const home = await temporaryFolder()
    const { file } = await linksDesk()

    const { code, stderr } = await run(["install", "--layout-file", file], fakeHost(home, { platform: "win32" }))

    expect(code).toBe(EXIT_FAILED)
    expect(stderr).toBe(`${PROJECT.cli}: Running the service is supported on macOS and Linux only.\n`)
    expect(await readdir(home)).toEqual([])
  })

  test("prints required install information on Linux", async () => {
    const home = await temporaryFolder()
    const { file } = await linksDesk()
    const host = fakeHost(home, { platform: "linux", env: { PATH: "/bin", XDG_CONFIG_HOME: join(home, ".config") } })

    const { code, stdout } = await run(["install", "--layout-file", file], host)

    expect(code).toBe(EXIT_OK)
    expect(stdout).toContain(
      `Installed the service (${join(home, ".config/systemd/user/io-github-craft-agent-desk-tools-links.timer")}).`,
    )
    expect(stdout).toContain("View logs with: journalctl --user -u io-github-craft-agent-desk-tools-links.service")
    expect(stdout).toContain("It puts the links in order at logon and every 10 minutes.")
    expect(stdout).toContain('Run "loginctl enable-linger" to keep the service running while logged out.')
  })

  test.each<[string, boolean]>([
    ["/made/up/.npm/_npx/1a2b/node_modules/example/dist/cli.js", true],
    ["/made/up/my_npx/dist/cli.js", false],
  ])("warns about npm's cache for npx: %s -> %p", async (script, warns) => {
    const home = await temporaryFolder()
    const { file } = await linksDesk()

    const self = { program: "/bin/node", script }
    const { code, stderr } = await run(["install", "--layout-file", file], fakeHost(home), { self })

    expect(code).toBe(EXIT_OK)
    expect(stderr.includes("npm's cache for npx")).toBe(warns)
    expect(stderr.includes(`"npm install --global ${PROJECT.npmPackage}"`)).toBe(warns)
    expect(stderr.endsWith(`again with: ${PROJECT.cli} service install --layout-file ${file}\n`)).toBe(warns)
  })

  test("status and uninstall output format", async () => {
    const home = await temporaryFolder()
    const { file } = await linksDesk()
    let loaded = false
    const host = fakeHost(home, {
      run: async (argv) => {
        if (argv[1] === "bootstrap") loaded = true
        if (argv[1] === "bootout") loaded = false
        if (argv[1] === "print") {
          return loaded
            ? { code: 0, stdout: "state = not running\nlast exit code = 0\n", stderr: "" }
            : { code: 113, stdout: "", stderr: "Could not find service" }
        }
        return { code: 0, stdout: "", stderr: "" }
      },
    })
    await run(["install", "--layout-file", file], host)

    const status = await run(["status"], host)

    expect(status.code).toBe(EXIT_OK)
    expect(status.stdout).toStartWith(
      [
        "Links service:",
        "  Installed: yes",
        "  Scheduled: yes",
        "  Last exit: 0",
        `  File: ${join(home, PLIST)}`,
        `  Log: ${join(home, "Library", "Logs", SERVICE_ID, "links.log")}`,
        "  Program: /bin/node",
        "  Script: /bin/cli.js",
        `  Settings: --layout-file ${file}`,
        "",
      ].join("\n"),
    )

    const uninstalled = await run(["uninstall"], host)

    expect(uninstalled).toEqual({
      code: EXIT_OK,
      stdout: "Uninstalled the service. The links stay as they are.\n",
      stderr: "",
    })
    expect(await stat(join(home, PLIST)).catch(() => undefined)).toBeUndefined()
    expect(await stat(join(home, "Library", "Application Support", SERVICE_ID)).catch(() => undefined)).toBeUndefined()
    expect((await run(["status"], host)).stdout).toStartWith("Links service:\n  Installed: no\n  Scheduled: no\n")
  })

  test("a status before the first run names no last exit", async () => {
    const home = await temporaryFolder()
    const { file } = await linksDesk()
    await run(["install", "--layout-file", file], fakeHost(home))
    const host = fakeHost(home, {
      run: async () => ({ code: 0, stdout: "last exit code = (never exited)\n", stderr: "" }),
    })

    const { code, stdout } = await run(["status"], host)

    expect(code).toBe(EXIT_OK)
    expect(stdout).toContain("  Scheduled: yes\n")
    expect(stdout).not.toContain("Last exit:")
  })

  test("a status after a run that failed says so and ends with 0", async () => {
    const home = await temporaryFolder()
    const { file } = await linksDesk()
    await run(["install", "--layout-file", file], fakeHost(home))
    const host = fakeHost(home, { run: async () => ({ code: 0, stdout: "last exit code = 1\n", stderr: "" }) })

    const { code, stdout } = await run(["status"], host)

    expect(code).toBe(EXIT_OK)
    expect(stdout).toContain("  Last exit: 1\n")
  })

  test.each<[string[], string]>([
    [[], "No service command given; use service install|uninstall|status."],
    [["start"], 'Unknown service command "start"; use service install|uninstall|status.'],
    [["install", "--quiet"], 'Unknown option "--quiet".'],
    [["status", "--layout-file", "/made/up/layout.json"], 'Unknown option "--layout-file".'],
    [["uninstall", "--clearance", "restricted"], 'Unknown option "--clearance".'],
  ])("ends with 2 for %j", async (argv, said) => {
    const home = await temporaryFolder()

    const { code, stdout, stderr } = await run(argv, fakeHost(home))

    expect([code, stdout]).toEqual([EXIT_USAGE, ""])
    expect(stderr).toBe(`${PROJECT.cli}: ${said}\n`)
    expect(await readdir(home)).toEqual([])
  })

  test("is a command of the command line", async () => {
    const result = await cli(["service", "start"], "", { env: {}, profile: PROJECT_PROFILE })

    expect(result.code).toBe(EXIT_USAGE)
    expect(result.stderr).toContain("use service install|uninstall|status.")
  })
})
