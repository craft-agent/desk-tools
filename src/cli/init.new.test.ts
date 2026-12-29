import { afterEach, describe, expect, test } from "bun:test"
import { chmod, lstat, mkdir, readFile, rmdir, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { readyLayout, removeTemporaryFolders } from "../core/layout/load.testing"
import { PROJECT } from "../project"
import { EXIT_FAILED, EXIT_OK, EXIT_USAGE } from "./command-io"
import { init, NOTHING, place, snapshot, type Answer } from "./init.testing"

afterEach(removeTemporaryFolders)

const TABLE = "Who may see what lies in a project:"
const AREA_FLAGS = ["--area", "Projects", "--area", "Home=restricted"]

async function audiencesOf(file: string) {
  const layout = await readyLayout(file)
  return { inbox: layout.audiences.inbox, areas: layout.areas.map(({ name, audience }) => `${name} ${audience}`) }
}

async function isThere(path: string): Promise<boolean> {
  return lstat(path).then(
    () => true,
    () => false,
  )
}

describe("init for a new desk", () => {
  test("asks for everything, shows the file and the folders, and makes them", async () => {
    const { root, file, flags } = await place()
    const run = await init(flags, { answers: [root, " Projects, Home ,", "", "restricted", "shared", "YES"] })
    expect(run.code).toBe(EXIT_OK)
    expect(run.asked).toEqual([
      "Where is the desk, or where should it be? An absolute path, or one that starts with ~/: ",
      "Which folders at its root group the projects? Names, with commas between them: ",
      'Who may see the projects in "Projects"? [private] ',
      'Who may see the projects in "Home"? [private] ',
      "Who may see what lies in the inbox? [private] ",
      "Go ahead? [y/N] ",
    ])
    expect(run.stderr.split(TABLE)).toHaveLength(2)
    expect(run.stderr).toContain(`This writes ${file}:\n\n${await readFile(file, "utf8")}\nand makes these folders:\n`)
    expect(run.stderr).toContain(`  ${root} (for your account alone)\n  ${join(root, "Projects")}\n`)
    expect(run.stdout).toBe(`The desk is ready. A harness works on it once its setting layout_file is ${file}.\n`)
    expect(await audiencesOf(file)).toEqual({ inbox: "shared", areas: ["Projects private", "Home restricted"] })
  })

  test("asks nothing that flags gave, also without a terminal", async () => {
    const { root, file, flags } = await place()
    const argv = [...flags, "--root", root, ...AREA_FLAGS, "--yes"]
    const run = await init(argv, { terminal: false })
    expect(run.code).toBe(EXIT_OK)
    expect(run.asked).toEqual([])
    expect(run.stderr).not.toContain(TABLE)
    expect(await audiencesOf(file)).toEqual({ inbox: "private", areas: ["Projects private", "Home restricted"] })
  })

  test("asks for what is left, and explains the audiences first", async () => {
    const { root, file, flags } = await place()
    const run = await init([...flags, "--root", root, ...AREA_FLAGS], { answers: ["public", "y"] })
    expect(run.code).toBe(EXIT_OK)
    expect(run.asked).toEqual(["Who may see what lies in the inbox? [private] ", "Go ahead? [y/N] "])
    expect(run.stderr).toStartWith(TABLE)
    expect((await audiencesOf(file)).inbox).toBe("public")
  })

  test("asks nothing with --yes at a terminal, and leaves the inbox private", async () => {
    const { root, file, flags } = await place()
    const run = await init([...flags, "--root", root, ...AREA_FLAGS, "--yes"])
    expect(run).toMatchObject({ code: EXIT_OK, asked: [] })
    expect(run.stderr).not.toContain(TABLE)
    expect((await audiencesOf(file)).inbox).toBe("private")
  })

  test("says that a harness without settings works on the file it reads by itself", async () => {
    const { folder, root } = await place()
    const env = { XDG_CONFIG_HOME: join(folder, "home") }
    const run = await init(["--root", root, ...AREA_FLAGS, "--yes"], { env })
    expect(run.stdout).toBe(
      "The desk is ready. Every harness whose settings name no other layout_file works on it from its next call on.\n",
    )
  })

  test("asks only to go ahead when flags gave every answer", async () => {
    const { root, flags } = await place()
    const run = await init([...flags, "--root", root, ...AREA_FLAGS, "--inbox", "shared"], { answers: ["y"] })
    expect(run.code).toBe(EXIT_OK)
    expect(run.asked).toEqual(["Go ahead? [y/N] "])
    expect(run.stderr).not.toContain(TABLE)
  })

  test("writes the file alone when every folder is there", async () => {
    const { root, flags } = await place()
    for (const name of ["Projects", "drafts", "inbox"]) await mkdir(join(root, name), { recursive: true })
    const run = await init([...flags, "--root", root, "--area", "Projects", "--yes"], { terminal: false })
    expect(run.code).toBe(EXIT_OK)
    expect(run.stderr).toStartWith("This writes ")
    expect(run.stderr).not.toContain("and makes these folders:")
  })

  test("asks again after an answer that does not hold", async () => {
    const { root, file, flags } = await place()
    const answers = ["Desk", root, " , ", "a/b", "drafts", "Projects", "Shared", "shared", "no one", "", "y"]
    const run = await init(flags, { answers })
    expect(run.code).toBe(EXIT_OK)
    expect(run.asked).toHaveLength(answers.length)
    for (const line of [
      "The desk needs an absolute path, or one that starts with ~/.\n",
      "Give at least one name.\n",
      '"a/b" is no name for a folder or a file.\n',
      '"drafts" is also the name at drafts.folder.\n',
      "Answer with one of public, shared, private, restricted.\n",
    ]) {
      expect(run.stderr).toContain(line)
    }
    expect(await audiencesOf(file)).toEqual({ inbox: "private", areas: ["Projects shared"] })
  })

  test("changes nothing when a question gets no answer or the person does not go ahead", async () => {
    const { folder, root, flags } = await place()
    const given: Answer[] = [root, "Projects", "", ""]
    const cases = [...given.keys(), given.length].map((count) => given.slice(0, count))
    for (const answers of [...cases, [...given, "n"], [...given, ""]]) {
      const run = await init(flags, { answers })
      expect(run.code).toBe(EXIT_FAILED)
      expect(run.stderr).toEndWith(NOTHING)
      expect(await snapshot(folder)).toEqual([])
    }
  })

  test("needs --yes without a terminal", async () => {
    const { folder, root, flags } = await place()
    const needsYes = await init([...flags, "--root", root, ...AREA_FLAGS], { terminal: false })
    expect(needsYes).toMatchObject({ code: EXIT_USAGE, asked: [] })
    expect(needsYes.stderr).toBe(`${PROJECT.cli}: Without a terminal, init needs --yes.\n`)
    expect(await snapshot(folder)).toEqual([])
  })

  test.each([
    ["at a terminal", true],
    ["without one", false],
  ])("needs --root and an --area with --yes %s", async (_name, terminal) => {
    const { folder, root, flags } = await place()
    for (const given of [["--root", root], AREA_FLAGS]) {
      const run = await init([...flags, ...given, "--yes"], { terminal })
      expect(run).toMatchObject({ code: EXIT_USAGE, asked: [] })
      expect(run.stderr).toBe(
        `${PROJECT.cli}: With --yes or without a terminal, a new layout needs --root and at least one --area.\n`,
      )
    }
    expect(await snapshot(folder)).toEqual([])
  })

  test.each([
    [["--root", "Desk"], "needs an absolute path"],
    [["--area", "a/b"], '"a/b" is no name'],
    [["--area", "inbox"], "also the name at inbox.folder"],
    [["--area", "=shared"], '"" is no name'],
    [["--area", "Home=secret"], '"secret" in --area is no audience'],
    [["--area", "Home="], '"" in --area is no audience'],
    [["--inbox", "Shared"], '"Shared" in --inbox is no audience'],
    [["--force"], "Init accepts only"],
    [["Projects"], "Init accepts only"],
    [["--root"], "needs a value"],
  ])("takes %j for a mistake in the command line", async (given, message) => {
    const { folder, flags } = await place()
    const run = await init([...flags, ...given])
    expect(run).toMatchObject({ code: EXIT_USAGE, asked: [], stdout: "" })
    expect(run.stderr).toContain(message)
    expect(await snapshot(folder)).toEqual([])
  })

  test("plans nothing where something else lies in a folder's place", async () => {
    const { folder, root, flags } = await place()
    await mkdir(root)
    await writeFile(join(root, "Projects"), "")
    const before = await snapshot(folder)
    const run = await init([...flags, "--root", root, ...AREA_FLAGS, "--yes"], { terminal: false })
    expect(run.code).toBe(EXIT_FAILED)
    expect(run.stderr).toBe(`Taken by something that is no folder of its own:\n  ${join(root, "Projects")}\n${NOTHING}`)
    expect(await snapshot(folder)).toEqual(before)
  })

  const unlessRoot = test.skipIf(process.getuid?.() === 0)
  unlessRoot("makes the folders before the file, so a file that cannot be written leaves no layout", async () => {
    const { root, file, flags } = await place()
    await mkdir(dirname(file))
    await chmod(dirname(file), 0o500)
    try {
      const run = await init([...flags, "--root", root, ...AREA_FLAGS, "--yes"], { terminal: false })
      expect(run.code).toBe(EXIT_FAILED)
      const made = [root, ...["Projects", "Home", "drafts", "inbox"].map((name) => join(root, name))]
      expect(run.stderr).toEndWith(
        `Made before that:\n${made.map((path) => `  ${path}\n`).join("")}` +
          `${PROJECT.cli}: There is no permission to make "${file}".\n`,
      )
      expect(await isThere(join(root, "Projects"))).toBe(true)
      expect(await isThere(file)).toBe(false)
    } finally {
      await chmod(dirname(file), 0o700)
    }
  })

  test("never replaces a file that appeared while it asked", async () => {
    const { root, file, flags } = await place()
    const appear = async () => {
      await mkdir(dirname(file))
      await writeFile(file, "theirs")
      return "y"
    }
    const run = await init([...flags, "--root", root, ...AREA_FLAGS, "--inbox", "private"], { answers: [appear] })
    expect(run.code).toBe(EXIT_FAILED)
    expect(run.stderr).toContain("is there already, and is never replaced.")
    expect(await readFile(file, "utf8")).toBe("theirs")
  })

  test("lists what it made when the written layout turns out not to be ready", async () => {
    const { root, flags } = await place()
    await mkdir(join(root, "Projects"), { recursive: true })
    const replace = async () => {
      await rmdir(join(root, "Projects"))
      await writeFile(join(root, "Projects"), "")
      return "y"
    }
    const run = await init([...flags, "--root", root, "--area", "Projects", "--inbox", "private"], {
      answers: [replace],
    })
    expect(run.code).toBe(EXIT_FAILED)
    expect(run.stderr).toEndWith(`Made before that:\n  ${join(root, "drafts")}\n  ${join(root, "inbox")}\n`)
    expect(run.stdout).toContain('areas[0].name: "Projects" at the root is no folder of its own.')
  })

  test("marks what could forge a line in a path", async () => {
    const { root, flags } = await place()
    const run = await init([...flags, "--root", `${root}\u202E`, ...AREA_FLAGS, "--inbox", "private"])
    expect(run.stderr).toContain(`  ${root}<U+202E>`)
    expect(run.stderr).not.toContain("\u202E")
  })

  test("says that it was cancelled", async () => {
    const { folder, flags } = await place()
    const run = await init(flags, { signal: AbortSignal.abort() })
    expect(run).toMatchObject({ code: EXIT_FAILED, stderr: `${PROJECT.cli}: Cancelled.\n` })
    expect(await snapshot(folder)).toEqual([])
  })
})
