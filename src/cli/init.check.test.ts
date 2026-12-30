import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders, smallest } from "../core/layout/load.testing"
import { INIT_COMMAND } from "../entry/person-command"
import { PROJECT } from "../project"
import { EXIT_FAILED, EXIT_OK, EXIT_USAGE } from "./command-io"
import { init, place, snapshot, written, type InitSetup } from "./init.testing"

afterEach(removeTemporaryFolders)

const HIDDEN = "Secret Prospect"

/** What a report says of the command, which names the file that was checked. */
const next = (purpose: string, file: string) => `To ${purpose}, run:\n  ${INIT_COMMAND} --layout-file ${file}\n`

/** Runs `init --check`, and holds that it wrote nothing. */
async function check({ folder, flags }: { folder: string; flags: string[] }, setup: InitSetup = {}) {
  const before = await snapshot(folder)
  const run = await init(["--check", ...flags], setup)
  expect(run.asked).toEqual([])
  expect(await snapshot(folder)).toEqual(before)
  return run
}

const hiddenProject = (root: string) => smallest(root, { areas: [{ name: "Projects", projects: [{ name: HIDDEN }] }] })

describe("init --check", () => {
  test("says that a complete desk is one", async () => {
    const made = await written((root) => smallest(root), "Desk/drafts", "Desk/inbox")
    expect(await check(made)).toMatchObject({
      code: EXIT_OK,
      stdout: `The layout at ${made.file} is valid, and nothing is missing.\n`,
      stderr: "",
    })
  })

  test("takes a folder that is only missing for no failure", async () => {
    const made = await written((root) => smallest(root), "Desk/drafts")
    expect(await check(made)).toMatchObject({
      code: EXIT_OK,
      stdout:
        `The layout at ${made.file} is valid.\n` +
        `Not there yet:\n  ${join(made.root, "inbox")}\n` +
        next("make what is missing", made.file),
      stderr: "",
    })
  })

  test("fails for what lies where a trash belongs", async () => {
    const made = await written((root) => smallest(root), "Desk/drafts", "Desk/inbox")
    await writeFile(join(made.root, "inbox", ".trash"), "")
    expect(await check(made)).toMatchObject({
      code: EXIT_FAILED,
      stdout:
        `The layout at ${made.file} is valid.\n` +
        `Taken by something that is no folder of its own:\n  ${join(made.root, "inbox", ".trash")}\n`,
    })
  })

  test("lists what is not there and what is taken", async () => {
    const made = await written((root) => smallest(root), "Desk")
    await writeFile(join(made.root, "drafts"), "")
    expect(await check(made, { terminal: false })).toMatchObject({
      code: EXIT_FAILED,
      stdout:
        `The layout at ${made.file} is valid.\n` +
        `Not there yet:\n  ${join(made.root, "inbox")}\n` +
        `Taken by something that is no folder of its own:\n  ${join(made.root, "drafts")}\n` +
        next("make what is missing", made.file),
    })
  })

  test("names no command when nothing is to be made", async () => {
    const made = await written((root) => smallest(root), "Desk/inbox")
    await writeFile(join(made.root, "drafts"), "")
    const run = await check(made)
    expect(run.code).toBe(EXIT_FAILED)
    expect(run.stdout).not.toContain("Not there yet:")
    expect(run.stdout).not.toContain("run:")
  })

  test("says that there is no layout", async () => {
    const made = await place()
    expect(await check(made)).toMatchObject({
      code: EXIT_FAILED,
      stdout: `There is no layout at ${made.file}.\n${next("make one", made.file)}`,
    })
  })

  test("says why a layout cannot be read", async () => {
    const made = await place()
    await mkdir(made.file, { recursive: true })
    expect(await check(made)).toMatchObject({
      code: EXIT_FAILED,
      stdout: `The layout at ${made.file} cannot be read. It is a folder.\n`,
    })
  })

  test("shows each place of an invalid layout at a terminal", async () => {
    const made = await written(hiddenProject, "Desk/Projects")
    expect(await check(made)).toMatchObject({
      code: EXIT_FAILED,
      stdout:
        `The layout at ${made.file} is not valid:\n` +
        `  areas[0].projects[0].name: "${HIDDEN}" in "Projects" is not there, or is no folder of its own. Where only its record is to stay, give its entry "folder": "none".\n`,
    })
    const broken = await written(() => "{")
    expect((await check(broken)).stdout).toContain("is not valid:\n  the file: ")
  })

  test("names no project and quotes no text of the file without a terminal", async () => {
    for (const content of [hiddenProject, () => `{"version": 1, "areas": [{"name": "${HIDDEN}" "x"}]}`]) {
      const made = await written(content, "Desk/Projects")
      const run = await check(made, { terminal: false })
      expect(run.code).toBe(EXIT_FAILED)
      expect(run.stdout).toStartWith(`The layout at ${made.file} is not valid: `)
      expect(run.stdout).toEndWith(".\nRun this on a terminal to see each place.\n")
      expect(run.stdout + run.stderr).not.toContain("Secret")
      expect(run.stdout + run.stderr).not.toContain("Prospect")
    }
  })

  test("tells a caller the kind of problem and the area", async () => {
    const made = await written(hiddenProject, "Desk/Projects")
    expect((await check(made, { terminal: false })).stdout).toContain(
      "is not valid: a project it names is not there, or is no folder of its own (in Projects).\n",
    )
  })

  test.each([[["--yes"]], [["--root", "/desk"]], [["--area", "Work"]], [["--inbox", "shared"]]])(
    "takes %j beside it for a mistake in the command line",
    async (given) => {
      const made = await place()
      const run = await init(["--check", ...made.flags, ...given])
      expect(run.code).toBe(EXIT_USAGE)
      expect(run.stderr).toBe(`${PROJECT.cli}: Option --check takes no other option than --layout-file.\n`)
    },
  )
})
