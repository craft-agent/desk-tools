import { afterEach, describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { mkdir, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { cloneOf, contents, linksDesk } from "../core/links/links.testing"
import { removeTemporaryFolders, withMode } from "../core/layout/load.testing"
import { PROJECT_PROFILE } from "../entry/profile"
import { PROJECT } from "../project"
import { linkLines } from "./links-lines"
import { cli } from "./testing"

afterEach(removeTemporaryFolders)

const now = () => new Date(2027, 0, 1, 3, 4, 13)
const WHEN = "2027-01-01 03:04:13"

const run = (file: string, args: string[] = [], env: Record<string, string> = {}, signal?: AbortSignal) =>
  cli(["links", "--layout-file", file, ...args], "", { env, profile: PROJECT_PROFILE, signal, now })

/** `Acme` with a link to make, one to replace, one to take away and a name that is taken. */
async function desk() {
  const made = await linksDesk()
  const { code, folderOf } = made
  const [shop, web, kit] = [
    await cloneOf(code, "shop", "acme/shop"),
    await cloneOf(code, "web", "acme/web"),
    await cloneOf(code, "kit", "acme/kit"),
  ]
  await cloneOf(code, "notes", "acme/notes")
  const folder = folderOf()
  await mkdir(folder)
  await symlink(shop, join(folder, "kit"))
  await symlink(join(code, "old"), join(folder, "old-site"))
  await writeFile(join(folder, "notes"), "mine")
  return { ...made, folder, shop, web, kit, code }
}

const TAKEN = "  ! notes stays: a file has the name for github.com/acme/notes"

describe("the links command", () => {
  test("puts the links in order and says each thing", async () => {
    const { file, code, folder, shop, web, kit } = await desk()
    const result = await run(file)
    expect(result).toEqual({
      code: 0,
      stderr: "",
      stdout: [
        "Projects/Acme/repos: 2 made, 1 replaced, 1 taken away",
        `  + shop -> ${shop}`,
        `  + web -> ${web}`,
        `  ~ kit -> ${kit}, led to ${shop}`,
        `  - old-site, led to ${join(code, "old")}`,
        TAKEN,
        "3 links in 1 project are in order.",
        "",
      ].join("\n"),
    })
    expect((await contents(folder)).kit).toBe(`-> ${kit}`)
  })

  test("says what would be done with --check, and changes nothing", async () => {
    const { file, code, folder, shop, web, kit } = await desk()
    const before = await contents(folder)
    const result = await run(file, ["--check"])
    expect(result.code).toBe(0)
    expect(result.stdout).toBe(
      [
        "Projects/Acme/repos: 2 would be made, 1 would be replaced, 1 would be taken away",
        `  + shop -> ${shop}`,
        `  + web -> ${web}`,
        `  ~ kit -> ${kit}, led to ${shop}`,
        `  - old-site, led to ${join(code, "old")}`,
        TAKEN,
        "0 links in 0 projects are in order.",
        "",
      ].join("\n"),
    )
    expect(await contents(folder)).toEqual(before)
  })

  test("says nothing with --quiet where nothing changed, and only of projects that did", async () => {
    const { file, code } = await desk()
    expect((await run(file, ["--quiet"])).stdout).toContain("Projects/Acme/repos: 2 made")
    expect(await run(file, ["--quiet"])).toEqual({ code: 0, stdout: "", stderr: "" })
    expect((await run(file)).stdout).toBe(
      ["Projects/Acme/repos: nothing changed", TAKEN, "3 links in 1 project are in order.", ""].join("\n"),
    )
    await cloneOf(code, "api", "acme/api")
    const quiet = await run(file, ["--quiet"])
    expect(quiet.stdout).toBe(
      [WHEN, "Projects/Acme/repos: 1 made", `  + api -> ${join(code, "api")}`, TAKEN, ""].join("\n"),
    )
  })

  test.each<[string, string[], number]>([
    ["there is no layout", ["--layout-file", "/nowhere/layout.json"], 1],
    ["the command line cannot be read", ["--bogus"], 2],
  ])("says when above an error with --quiet, where %s", async (_, args, code) => {
    const argv = ["links", "--quiet", ...args]
    const result = await cli(argv, "", { env: {}, profile: PROJECT_PROFILE, now })
    expect([result.code, result.stdout]).toEqual([code, ""])
    expect(result.stderr).toStartWith(`${WHEN}\n${PROJECT.cli}: `)
  })

  test("takes the time from the system's clock where none is given", async () => {
    const argv = ["links", "--quiet", "--bogus"]
    const result = await cli(argv, "", { env: {}, profile: PROJECT_PROFILE })
    expect(result.stderr).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\n/)
  })

  test("says that nothing would change with --check", async () => {
    const { file, code } = await linksDesk()
    await cloneOf(code, "shop", "acme/shop")
    await run(file)
    expect((await run(file, ["--check"])).stdout).toBe("1 link in 1 project is in order.\n")
  })

  test("tells what it could not see, closed or not looked at, but for --quiet", async () => {
    const areas = [{ name: "Projects" }, { name: "Home", audience: "restricted" }]
    const records = { "Projects/Acme": ["github.com/acme"], "Projects/Broken": null, "Home/Birch": ["github.com/b"] }
    const { root, file, folderOf } = await linksDesk(records, {
      areas,
      changes: { clones: ["/nowhere-for-clones"] },
    })
    await writeFile(join(root, "cards/Projects/Broken.json"), "{")
    await writeFile(folderOf(), "mine")
    expect((await run(file)).stdout).toBe(
      [
        "0 links in 0 projects are in order.",
        "Closed to this command: Home. With --clearance restricted it is looked at as well.",
        "No folder, so nothing is done there:",
        "  Projects/Acme/repos",
        "Folders for clones that are not there, cannot be listed or lead to the desk:",
        "  /nowhere-for-clones",
        "Broken records, whose projects are left alone:",
        "  cards/Projects/Broken.json",
        "",
      ].join("\n"),
    )
    expect(await run(file, ["--quiet"])).toEqual({ code: 0, stdout: "", stderr: "" })
  })

  test("says what was stopped, closed, above the clearance or not listed, but for --quiet", () => {
    const order = { folder: "repos", projects: [], in_order: 2, in_order_projects: 2 }
    const found = {
      ...order,
      clones_incomplete: true as const,
      left_out: ["Home", "Vault"],
      above_clearance: ["Home/Birch"],
      unread: ["Work", "cards/Work"],
    }
    expect(linkLines(found, { check: false, quiet: false })).toEqual([
      "2 links in 2 projects are in order.",
      "Closed to this command: Home, Vault. With --clearance restricted they are looked at as well.",
      "Above the clearance of this command, so their links are left alone:",
      "  Home/Birch",
      "Cannot be listed:",
      "  Work",
      "  cards/Work",
      "The search for clones stopped at its limit, so links can be missing.",
    ])
    expect(linkLines(found, { check: false, quiet: true })).toEqual([])
  })

  test("says what has a name and where a repository is elsewhere, neither on its own with --quiet", () => {
    const repository = "github.com/acme/x"
    const taken = [
      { name: "a", repository, by: "folder" as const },
      { name: "b", repository, by: "link" as const, leads_to: "/home/jane/.config" },
      { name: "c", repository, by: "other" as const },
      { name: "d", repository },
    ]
    const elsewhere = [
      { name: "e", repository, projects: ["Projects/Lamp"] },
      { name: "f", repository, projects: ["Projects/Lamp", "Projects/Oak"] },
    ]
    const none = { made: [], replaced: [], taken_away: [], unnamed: [], failed: [] }
    const projects = [{ project: "Projects/Acme", ...none, taken, elsewhere }]
    const order = { folder: "repos", projects, in_order: 2, in_order_projects: 1 }
    expect(linkLines(order, { check: false, quiet: false })).toEqual([
      "Projects/Acme/repos: nothing changed",
      `  ! a stays: a folder has the name for ${repository}`,
      `  ! b stays: a link to /home/jane/.config, where no clone was found, has the name for ${repository}`,
      `  ! c stays: something else has the name for ${repository}`,
      `  ! d stays: something else has the name for ${repository}`,
      `  ! e is there all the same: Projects/Lamp has ${repository}, and fewer people may see that project`,
      `  ! f is there all the same: Projects/Lamp, Projects/Oak have ${repository}, and fewer people may see those projects`,
      "2 links in 1 project are in order.",
    ])
    expect(linkLines(order, { check: false, quiet: true })).toEqual([])
    const changed = [{ ...projects[0]!, made: [{ name: "g", repository, clone: "/code/g" }] }]
    const quiet = linkLines({ ...order, projects: changed }, { check: false, quiet: true })
    expect(quiet.filter((line) => line.includes("all the same"))).toEqual([])
    expect(quiet).toContain(`  ! a stays: a folder has the name for ${repository}`)
  })

  test("says that a repository gets no link, but for --quiet", async () => {
    const { file, code } = await linksDesk()
    await cloneOf(code, "agents", "acme/.agents")
    const said = "  ! github.com/acme/.agents gets no link: its address gives no name that is plain and its own"
    expect((await run(file)).stdout).toBe(
      ["Projects/Acme/repos: nothing changed", said, "0 links in 0 projects are in order.", ""].join("\n"),
    )
    expect((await run(file, ["--quiet"])).stdout).toBe("")
  })

  test("is about one project with --project, which names no area that is closed", async () => {
    const areas = [{ name: "Projects" }, { name: "Home", audience: "restricted" }]
    const { file, code, folderOf } = await linksDesk(
      { "Projects/Acme": ["github.com/acme"], "Projects/Beta": ["github.com/beta"] },
      { areas },
    )
    await cloneOf(code, "shop", "acme/shop")
    await cloneOf(code, "tool", "beta/tool")
    const result = await run(file, ["--project", "beta"])
    expect(result.stdout).toStartWith("Projects/Beta/repos: 1 made\n")
    expect(result.stdout).not.toContain("Closed")
    expect(existsSync(folderOf())).toBe(false)
  })

  test("ends with 1 when something failed, and says why", async () => {
    const { file, code, folderOf } = await linksDesk()
    await cloneOf(code, "shop", "acme/shop")
    await mkdir(folderOf(), { mode: 0o500 })
    const result = await run(file)
    expect(result.code).toBe(1)
    expect(result.stdout).toContain("Projects/Acme/repos: 1 failed\n  ! shop: EACCES\n")
    expect((await run(file, ["--check"])).code).toBe(0)
  })

  test("says that a folder cannot be listed", async () => {
    const { file, code, folderOf } = await linksDesk()
    await cloneOf(code, "shop", "acme/shop")
    await mkdir(folderOf())
    await withMode(folderOf(), 0o100, async () => {
      const result = await run(file)
      expect(result.code).toBe(1)
      expect(result.stdout).toContain("Projects/Acme/repos: 1 failed\n  ! the folder: EACCES\n")
    })
  })

  test("marks what could forge a line in a name", async () => {
    const { file, code, folderOf } = await linksDesk()
    await mkdir(folderOf())
    await symlink(join(code, "gone"), join(folderOf(), "a\u202Eb"))
    expect((await run(file, ["--check"])).stdout).not.toContain("\u202E")
  })

  test.each<[string[], string]>([
    [["--bogus"], "--bogus"],
    [["--project"], "Option --project needs a value."],
    [["--check=true"], "Option --check takes no value."],
    [["--quiet", "--quiet"], "Option --quiet is given twice."],
    [["--clearance", "everyone"], "everyone"],
  ])("ends with 2 for %j", async (args, said) => {
    const { file } = await linksDesk()
    const result = await run(file, args)
    expect([result.code, result.stdout]).toEqual([2, ""])
    expect(result.stderr).toContain(said)
  })

  test.each<[string, Record<string, unknown>, string]>([
    ["names no folder for links", { clone_links: undefined }, "The layout names no folder for links to clones."],
    ["names none for records", { records: undefined }, "The layout names no folder for records"],
  ])("is refused where the layout %s", async (_, changes, said) => {
    const { file } = await linksDesk({ "Projects/Acme": null }, { changes })
    const result = await run(file)
    expect([result.code, result.stdout]).toEqual([2, ""])
    expect(result.stderr).toStartWith(`${PROJECT.cli}: ${said}`)
  })

  test("ends with 1 where there is no layout", async () => {
    const result = await run("/nowhere/layout.json")
    expect(result.code).toBe(1)
    expect(result.stderr).toContain("/nowhere/layout.json")
  })

  test("reads its settings from the environment, and takes a cancellation", async () => {
    const { file, code, folderOf } = await linksDesk()
    await cloneOf(code, "shop", "acme/shop")
    const env = { DESK_TOOLS_LAYOUT_FILE: file }
    const argv = { env, profile: PROJECT_PROFILE, signal: AbortSignal.abort() }
    expect(await cli(["links"], "", argv)).toEqual({
      code: 1,
      stdout: "",
      stderr: `${PROJECT.cli}: Cancelled.\n`,
    })
    expect(existsSync(folderOf())).toBe(false)
  })
})
