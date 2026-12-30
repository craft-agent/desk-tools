import { afterEach, describe, expect, test } from "bun:test"
import { readFile, symlink } from "node:fs/promises"
import { join, parse } from "node:path"
import { check, writeFiles } from "../check/check.testing"
import { projectReadTool } from "../projects/read"
import { invoke, type ToolSpec } from "../tool"
import { judgeClonePlaces } from "./clone-places"
import {
  deskOf,
  INIT_COMMAND,
  layoutFile,
  makeFolders,
  placesOf,
  problemsOf,
  readyLayout,
  removeTemporaryFolders,
  smallest,
  temporaryFolder,
  withMode,
} from "./load.testing"
import { layoutReadTool } from "./read"
import { MAX_CLONE_PLACES } from "./schema"

afterEach(removeTemporaryFolders)

const onDesk = (given: string) => `"${given}" lies on the desk. Name folders outside of it.`
const holds = (given: string) => `"${given}" holds the desk. Name a folder below it.`

/** A desk in a folder of its own, and a folder beside it. */
async function around(desk = "desk") {
  const top = await temporaryFolder()
  await makeFolders(top, `${desk}/Projects/Acme/docs`, "code")
  return { top, root: join(top, desk), code: join(top, "code") }
}

const fileWith = (root: string, clones: unknown) => layoutFile(smallest(root, { clones }))

const detailsOf = async (file: string) => (await problemsOf(file)).map(({ where, detail }) => [where, detail])

describe("clones", () => {
  test("are none where the file names none", async () => {
    const { file } = await deskOf([])
    expect((await readyLayout(file)).clones).toEqual([])
  })

  test("are each given as the file has it and as the absolute path, no link followed", async () => {
    const { top, root, code } = await around()
    await symlink(code, join(top, "link"))
    const clones = [code, `${top}/link/`, join(top, "gone"), `${top}/code/../code/x`]
    const layout = await readyLayout(await fileWith(root, clones))
    const at = [code, join(top, "link"), join(top, "gone"), join(code, "x")]
    expect(layout.clones).toEqual(clones.map((given, index) => ({ given, at: at[index]! })))
  })

  test("stand for a folder below the home with ~/ in front", async () => {
    const { top, root } = await around()
    expect(judgeClonePlaces(["~/code", "~/gone"], [root], top)).toEqual({
      places: [
        { given: "~/code", at: join(top, "code") },
        { given: "~/gone", at: join(top, "gone") },
      ],
      problems: [],
    })
  })

  test("cannot hold the desk as ~ does", async () => {
    const { top, root } = await around()
    const found = judgeClonePlaces(["~"], [root], top)
    expect([found.places, found.problems.map(({ detail }) => detail)]).toEqual([[], [holds("~")]])
  })

  test.each(["code", "./code", "", "~jane/code"])("cannot be %j, which is no absolute path", async (given) => {
    const { root, code } = await around()
    expect(await detailsOf(await fileWith(root, [code, given]))).toEqual([
      ["clones[1]", `"${given}" is no absolute path, nor one below "~/".`],
    ])
  })

  test("cannot be the desk, lie in it or hold it, whether or not anything is there", async () => {
    const { top, root } = await around()
    const filesystem = parse(root).root
    const wrong: [string, string][] = [
      [root, onDesk(root)],
      [`${root}/`, onDesk(`${root}/`)],
      [join(root, "Projects"), onDesk(join(root, "Projects"))],
      [join(root, "Nowhere", "Code"), onDesk(join(root, "Nowhere", "Code"))],
      [`${top}/code/../desk/Code`, onDesk(`${top}/code/../desk/Code`)],
      [top, holds(top)],
      [filesystem, holds(filesystem)],
    ]
    const file = await fileWith(
      root,
      wrong.map(([given]) => given),
    )
    expect(await detailsOf(file)).toEqual(wrong.map(([, detail], index) => [`clones[${index}]`, detail]))
  })

  test("are compared name by name, so that a longer name is another folder", async () => {
    const { top, root } = await around("Desktop")
    const beside = [join(top, "Desktop2"), join(top, "Desk"), join(top, "Desktop2", "Code")]
    expect((await readyLayout(await fileWith(root, beside))).clones).toHaveLength(3)
  })

  test("take two spellings of a name for one folder, as a volume may", async () => {
    const { top, root } = await around("Caf\u00e9")
    const spelled = [join(top, "CAF\u00c9", "Code"), join(top, "cafe\u0301")]
    expect(await placesOf(await fileWith(root, spelled))).toEqual(["wrong_value clones[0]", "wrong_value clones[1]"])
  })

  test("are held against the root as the file gives it and as it really is, where that is a link", async () => {
    const { top, root } = await around()
    await symlink(root, join(top, "way"))
    const inside = [join(root, "Code"), join(top, "way", "Code"), join(top, "way")]
    const file = await fileWith(join(top, "way"), inside)
    expect(await placesOf(file)).toEqual(inside.map((_, index) => `wrong_value clones[${index}]`))
  })

  test("are held against the root that the file gives where nothing is there", async () => {
    const { top } = await around()
    const file = await fileWith(join(top, "nowhere"), ["code", top, join(top, "code")])
    expect(await placesOf(file)).toEqual(["root root", "wrong_value clones[0]", "wrong_value clones[1]"])
  })

  test("are judged by their form alone where the root is no path", async () => {
    const { top } = await around()
    expect(await placesOf(await fileWith("desk", ["code", top]))).toEqual(["root root", "wrong_value clones[0]"])
  })

  test("are a list of at most 20 texts", async () => {
    const { root, code } = await around()
    const many = (count: number) => Array<string>(count).fill(code)
    expect((await readyLayout(await fileWith(root, many(MAX_CLONE_PLACES)))).clones).toHaveLength(20)
    expect(await placesOf(await fileWith(root, many(MAX_CLONE_PLACES + 1)))).toEqual(["wrong_value clones"])
    expect(await placesOf(await fileWith(root, [1]))).toEqual(["wrong_value clones[0]"])
  })

  test("have their number in the format's page as the code has it", async () => {
    const page = await readFile(new URL("../../../docs/layout.md", import.meta.url), "utf8")
    expect(page).toMatch(new RegExp(`^\\| \`clones\` +\\| list of paths +\\|.*at most ${MAX_CLONE_PLACES} +\\|$`, "m"))
  })
})

describe("a desk that names folders for clones", () => {
  const form = { kept: ["docs"], required: ["docs"] }

  /** What a desk tells: its layout read and checked, and its projects listed. */
  async function answers(changes: (root: string) => Promise<Record<string, unknown>>) {
    const { root } = await around()
    const guide = "See `./code`, `../../code` and `../../clones`.\n"
    await writeFiles(root, { "Projects/Acme/AGENTS.md": guide, "AGENTS.md": "Ask `./clones`.\n" })
    const file = await layoutFile(smallest(root, { areas: [{ name: "Projects" }], form, ...(await changes(root)) }))
    const ask = (tool: ToolSpec, method: string) =>
      invoke(tool, { method }, { cwd: "/", options: { layout_file: file } })
    const told = JSON.stringify([
      await ask(layoutReadTool(INIT_COMMAND), "view"),
      await check(file),
      await ask(projectReadTool(INIT_COMMAND), "list"),
    ])
    return { file, root, told: told.replaceAll(root, "<desk>") }
  }

  test("says to every other tool what one that names none says", async () => {
    const without = (await answers(async () => ({}))).told
    const elsewhere = await temporaryFolder()
    for (const clones of [[elsewhere], [join(elsewhere, "gone")], []]) {
      expect((await answers(async () => ({ clones }))).told).toBe(without)
    }
  })

  // Loading would change the path of a link, or refuse the one to the desk, if it looked at any.
  test("is loaded without a look at any of them", async () => {
    const without = (await answers(async () => ({}))).told
    const top = await temporaryFolder()
    await makeFolders(top, "shut/code", "code")
    await symlink(join(top, "code"), join(top, "link"))
    await symlink(join(top, "loop"), join(top, "loop"))
    const clones = ["shut/code", "link", "loop", "way"].map((name) => join(top, name))
    await withMode(join(top, "shut"), 0o000, async () => {
      const made = await answers(async (root) => {
        await symlink(root, join(top, "way"))
        return { clones }
      })
      expect(made.told).toBe(without)
      expect((await readyLayout(made.file)).clones).toEqual(clones.map((given) => ({ given, at: given })))
    })
  })
})
