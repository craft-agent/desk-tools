import { afterEach, describe, expect, spyOn, test } from "bun:test"
import { symlink } from "node:fs/promises"
import { join } from "node:path"
import { makeFolders, removeTemporaryFolders, temporaryFolder } from "../layout/load.testing"
import * as search from "../repositories/clones"
import { clone } from "../repositories/clones.testing"
import { invoke } from "../tool"
import { projectEditTool } from "./edit"
import { projectEnsureTool } from "./ensure"
import { cardDesk } from "./known.testing"
import { view } from "./read.testing"

afterEach(removeTemporaryFolders)

const NAMED = ["github.com/acme", "git@git.example:themes/garden.git", "!github.com/acme/old-site"]

/** A desk whose project `Acme` names these repositories, and a folder for clones beside it. */
async function setUp(records: Record<string, string[]> = { Acme: NAMED }, areas: unknown[] = [{ name: "Projects" }]) {
  const code = await temporaryFolder()
  const cards = Object.fromEntries(
    Object.entries(records).map(([name, repositories]) => [`Projects/${name}`, { repositories }]),
  )
  const folders = Object.keys(records).map((name) => `Projects/${name}`)
  const desk = await cardDesk(areas, folders, cards, { clones: [code] })
  return { ...desk, code }
}

const shownClones = (code: string, result: Record<string, any>) =>
  result.clones.map(({ repository, path }: any) => `${path.slice(code.length + 1)} ${repository}`)

describe("desk_project_read view of a project's repositories", () => {
  test("gives them by their addresses, and where their clones lie", async () => {
    const { code, file } = await setUp()
    for (const name of ["web", "shop", "old-site"]) await clone(code, name)
    const result = await view(file, "Acme")
    expect(result.project.repositories).toEqual([
      "github.com/acme",
      "git.example/themes/garden",
      "!github.com/acme/old-site",
    ])
    expect(result.clones).toEqual([
      { repository: "github.com/acme/shop", path: join(code, "shop") },
      { repository: "github.com/acme/web", path: join(code, "web") },
    ])
    expect([result.clones_total, result.without_clone]).toEqual([2, ["git.example/themes/garden"]])
    expect(result).not.toHaveProperty("clones_unread")
    expect(result).not.toHaveProperty("clones_incomplete")
    expect(result.project).not.toHaveProperty("clones")
  })

  test("says that none was found", async () => {
    const { file } = await setUp({ Acme: ["github.com/acme"] })
    const result = await view(file, "Acme")
    expect([result.clones, result.clones_total, result.without_clone]).toEqual([[], 0, ["github.com/acme"]])
  })

  test("gives no password of a remote or of a record", async () => {
    const { code, file } = await setUp({ Acme: ["https://jane:s3cret@github.com/acme"] })
    await clone(code, "shop", '[remote "origin"]\n\turl = https://jane:t0ken@github.com/acme/shop\n')
    const result = await view(file, "Acme")
    expect(result.project.repositories).toEqual(["github.com/acme"])
    expect(shownClones(code, result)).toEqual(["shop github.com/acme/shop"])
    expect(JSON.stringify(result)).not.toMatch(/jane|s3cret|t0ken/)
  })

  test("leaves a clone to the project that names it more exactly, which counts as found", async () => {
    const { code, file } = await setUp({ Acme: ["github.com/acme"], Shop: ["github.com/acme/shop"] })
    await clone(code, "shop")
    const [acme, shop] = [await view(file, "Acme"), await view(file, "Shop")]
    expect([acme.clones, acme.without_clone]).toEqual([[], undefined])
    expect(shownClones(code, shop)).toEqual(["shop github.com/acme/shop"])
  })

  test("is not changed by a hidden project that names a repository of a visible owner", async () => {
    const areas = (entries: unknown[]) => [{ name: "Projects", projects: entries }]
    const merger = [{ name: "Merger", audience: "restricted" }]
    const open = { Acme: ["github.com/acme"] }
    const with_ = await setUp({ ...open, Merger: ["github.com/acme/shop"] }, areas(merger))
    const without = await setUp(open, areas([]))
    const answers = []
    for (const desk of [with_, without]) {
      await clone(desk.code, "shop")
      const { root: _, ...result } = await view(desk.file, "Acme")
      answers.push(JSON.stringify(result).replaceAll(desk.code, "<code>"))
    }
    expect(answers[0]).toBe(answers[1]!)
    expect(answers[0]).toContain('"repository":"github.com/acme/shop"')
  })

  test("says which folders for clones it could not look into", async () => {
    const code = await temporaryFolder()
    const clones = [join(code, "gone"), join(code, "desk")]
    const desk = await cardDesk(
      [{ name: "Projects" }],
      ["Projects/Acme"],
      { "Projects/Acme": { repositories: ["github.com/acme"] } },
      { clones },
    )
    await symlink(desk.root, clones[1]!)
    expect((await view(desk.file, "Acme")).clones_unread).toEqual(clones)
  })

  test("says that the search stopped early", async () => {
    const { file } = await setUp()
    const found = { clones: [], unread: [], incomplete: true }
    const spy = spyOn(search, "findClones").mockResolvedValue(found)
    try {
      expect((await view(file, "Acme")).clones_incomplete).toBe(true)
    } finally {
      spy.mockRestore()
    }
  })

  test("gives at most 200 clones and counts them all", async () => {
    const { file } = await setUp()
    const address = { host: "github.com", path: "acme/shop" }
    const clones = Array.from({ length: 201 }, (_, at) => ({ path: `/code/${at}`, address }))
    const spy = spyOn(search, "findClones").mockResolvedValue({ clones, unread: [], incomplete: false })
    try {
      const result = await view(file, "Acme")
      expect([result.clones.length, result.clones_total]).toEqual([200, 201])
    } finally {
      spy.mockRestore()
    }
  })

  test.each<[string, Record<string, string[]>, unknown]>([
    ["a record without repositories", { Acme: [] }, ["code"]],
    ["a layout without folders for clones", { Acme: NAMED }, []],
  ])("looks at no folder for %s", async (_, records, places) => {
    const code = await temporaryFolder()
    await makeFolders(code, "code")
    const desk = await cardDesk(
      [{ name: "Projects" }],
      ["Projects/Acme"],
      { "Projects/Acme": { repositories: records.Acme } },
      { clones: (places as string[]).map((name) => join(code, name)) },
    )
    const spy = spyOn(search, "findClones")
    try {
      const result = await view(desk.file, "Acme")
      expect(spy).not.toHaveBeenCalled()
      expect(Object.keys(result).sort()).toEqual(["project", "root"])
    } finally {
      spy.mockRestore()
    }
  })
})

describe("desk_project_ensure and desk_project_edit", () => {
  test("answer with the repositories and nothing of the clones", async () => {
    const { code, file } = await setUp()
    await clone(code, "shop")
    const ctx = { cwd: "/", options: { layout_file: file }, confirm: async () => true }
    const spy = spyOn(search, "findClones")
    try {
      const ensured: any = await invoke(projectEnsureTool("init"), { area: "Projects", name: "Acme" }, ctx)
      const edited: any = await invoke(projectEditTool("init"), { project: "Acme", status: "ended" }, ctx)
      for (const result of [ensured, edited]) {
        expect(result.project.repositories).toHaveLength(3)
        expect(JSON.stringify(result)).not.toContain(code)
      }
      expect(spy).not.toHaveBeenCalled()
    } finally {
      spy.mockRestore()
    }
  })
})
