import { afterEach, describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { chmod, mkdir, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { readyLayout, removeTemporaryFolders, smallest } from "../core/layout/load.testing"
import { PROJECT } from "../project"
import { EXIT_FAILED, EXIT_OK, EXIT_USAGE } from "./command-io"
import { init, NOTHING, place, snapshot, written } from "./init.testing"

afterEach(removeTemporaryFolders)

/** A place with the smallest layout, changed as given, and these folders in it. */
const writtenSmallest = (changes: Record<string, unknown> = {}, ...folders: string[]) =>
  written((root) => smallest(root, changes), ...folders)

const AREAS = [{ name: "Projects" }, { name: "Home", audience: "restricted" }]

describe("init with a layout that is there", () => {
  test("makes only what is missing, and nothing on a second run", async () => {
    const { folder, root, flags } = await writtenSmallest({ areas: AREAS }, "Desk/Projects/Acme")
    await chmod(join(root, "Projects"), 0o750)
    const run = await init([...flags, "--yes"], { terminal: false })
    expect(run.code).toBe(EXIT_OK)
    expect(run.stderr).toBe(
      `This makes these folders:\n  ${join(root, "Home")} (for your account alone)\n` +
        `  ${join(root, "drafts")}\n  ${join(root, "inbox")}\n`,
    )
    expect(run.stdout).toBe(
      `Made 3 folders.\n  ${join(root, "Home")}\n  ${join(root, "drafts")}\n  ${join(root, "inbox")}\n`,
    )

    const before = await snapshot(folder)
    const again = await init(flags, { terminal: false })
    expect(again).toMatchObject({ code: EXIT_OK, stderr: "", asked: [] })
    expect(again.stdout).toEndWith("is valid, and nothing is missing.\n")
    expect(again.stdout).toStartWith("Nothing to do: the layout at ")
    expect(await snapshot(folder)).toEqual(before)
  })

  test("lists what it made before something came in the way, and then says why it stopped", async () => {
    const { root, flags } = await writtenSmallest({ areas: AREAS }, "Desk")
    const appear = async () => {
      await writeFile(join(root, "drafts"), "")
      return "y"
    }
    const run = await init(flags, { answers: [appear] })
    expect(run).toMatchObject({ code: EXIT_FAILED, stdout: "" })
    expect(run.stderr).toEndWith(
      `Made before that:\n  ${join(root, "Projects")}\n  ${join(root, "Home")}\n` +
        `${PROJECT.cli}: "${join(root, "drafts")}" cannot be made: something else is in the way now. Run the command again.\n`,
    )
  })

  test("lists what it made before it was cancelled", async () => {
    const { root, flags } = await writtenSmallest({ areas: AREAS }, "Desk")
    const controller = new AbortController()
    Object.defineProperty(controller.signal, "aborted", { get: () => existsSync(join(root, "Home")) })
    const run = await init([...flags, "--yes"], { signal: controller.signal })
    expect(run).toMatchObject({ code: EXIT_FAILED, stdout: "" })
    expect(run.stderr).toEndWith(
      `Made before that:\n  ${join(root, "Projects")}\n  ${join(root, "Home")}\n${PROJECT.cli}: Cancelled.\n`,
    )
  })

  test("asks before it makes a folder", async () => {
    const { folder, root, flags } = await writtenSmallest({}, "Desk/drafts")
    const before = await snapshot(folder)
    const declined = await init(flags, { answers: ["no"] })
    expect(declined).toMatchObject({ code: EXIT_FAILED, asked: ["Go ahead? [y/N] "], stdout: "" })
    expect(declined.stderr).toEndWith(NOTHING)
    const needsYes = await init(flags, { terminal: false })
    expect(needsYes.code).toBe(EXIT_USAGE)
    expect(needsYes.stderr).toBe(`${PROJECT.cli}: Without a terminal, init needs --yes.\n`)
    expect(await snapshot(folder)).toEqual(before)
    const agreed = await init(flags, { answers: ["y"] })
    expect(agreed.stdout).toBe(`Made 1 folder.\n  ${join(root, "inbox")}\n`)
  })

  test.each([
    [["--root", "/elsewhere"], "--root"],
    [["--area", "Work"], "--area"],
    [["--inbox", "shared"], "--inbox"],
  ])("refuses %j, which only a new layout takes", async (given, flag) => {
    const { folder, file, flags } = await writtenSmallest({}, "Desk")
    const before = await snapshot(folder)
    const run = await init([...flags, ...given, "--yes"])
    expect(run.code).toBe(EXIT_USAGE)
    expect(run.stderr).toBe(
      `${PROJECT.cli}: There is a layout at ${file} already. Change it there; ${flag} is for a new one.\n`,
    )
    expect(await snapshot(folder)).toEqual(before)
  })

  test("makes nothing where something else lies in a folder's place", async () => {
    const { folder, root, flags } = await writtenSmallest({}, "Desk")
    await writeFile(join(root, "drafts"), "")
    const before = await snapshot(folder)
    const run = await init([...flags, "--yes"])
    expect(run.code).toBe(EXIT_FAILED)
    expect(run.stderr).toBe(`Taken by something that is no folder of its own:\n  ${join(root, "drafts")}\n${NOTHING}`)
    expect(await snapshot(folder)).toEqual(before)
  })

  test("makes the desk of a layout that was written first", async () => {
    const { root, file, flags } = await writtenSmallest({ areas: AREAS })
    const run = await init(flags, { answers: ["y"] })
    expect(run.code).toBe(EXIT_OK)
    expect(run.stdout).toStartWith(`Made 5 folders.\n  ${root}\n`)
    expect((await readyLayout(file)).root).toBe(root)
  })

  test("says what a new desk still lacks when the layout names projects", async () => {
    const { flags } = await writtenSmallest({ areas: [{ name: "Projects", projects: [{ name: "Acme" }] }] })
    const run = await init([...flags, "--yes"])
    expect(run.code).toBe(EXIT_FAILED)
    expect(run.stdout).toStartWith("Made 4 folders.\n")
    expect(run.stdout).toContain('areas[0].projects[0].name: "Acme" in "Projects" is not there')
  })

  test("leaves a root that is a link whose target is gone", async () => {
    const { folder, root, flags } = await writtenSmallest()
    await symlink(join(folder, "gone"), root)
    const before = await snapshot(folder)
    const run = await init([...flags, "--yes"])
    expect(run.code).toBe(EXIT_FAILED)
    expect(run.stderr).toContain("is not valid:\n  root: ")
    expect(run.stderr).toEndWith(NOTHING)
    expect(await snapshot(folder)).toEqual(before)
  })

  test("changes nothing for a layout that is wrong in more than its root", async () => {
    const { folder, flags } = await writtenSmallest({ extra: 1 })
    const before = await snapshot(folder)
    const run = await init([...flags, "--yes"])
    expect(run).toMatchObject({ code: EXIT_FAILED, stdout: "" })
    expect(run.stderr).toContain("  extra: ")
    expect(run.stderr).toEndWith(NOTHING)
    expect(await snapshot(folder)).toEqual(before)
  })

  test("changes nothing for a layout that cannot be read", async () => {
    const { folder, file, flags } = await place()
    await mkdir(file, { recursive: true })
    const before = await snapshot(folder)
    const run = await init([...flags, "--yes"])
    expect(run.code).toBe(EXIT_FAILED)
    expect(run.stderr).toBe(`The layout at ${file} cannot be read. It is a folder.\n${NOTHING}`)
    expect(await snapshot(folder)).toEqual(before)
  })
})
