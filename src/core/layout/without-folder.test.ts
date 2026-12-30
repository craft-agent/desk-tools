import { afterEach, describe, expect, test } from "bun:test"
import { symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { openAs, refusal } from "./desk.testing"
import {
  deskOf,
  idOf,
  layoutFile,
  makeFolders,
  placesOf,
  problemsOf,
  readyLayout,
  removeTemporaryFolders,
  smallest,
  temporaryFolder,
} from "./load.testing"

afterEach(removeTemporaryFolders)

const FREE = { kept: [], required: [], other: [], free: true }

const merger = (changes: Record<string, unknown> = {}) => ({ name: "Merger", folder: "none", ...changes })

async function fileWith(root: string, ...projects: unknown[]) {
  return layoutFile(smallest(root, { areas: [{ name: "Projects", audience: "shared", projects }] }))
}

describe('an entry with "folder": "none"', () => {
  test.each([
    ["nothing", async () => {}],
    ["a file", (path: string) => writeFile(path, "")],
    ["a link", (path: string) => symlink(join(path, "..", "Acme"), path)],
  ])("marks by name where %s is there", async (_, make) => {
    const root = await temporaryFolder()
    await makeFolders(root, "Projects/Acme")
    await make(join(root, "Projects", "Merger"))
    const [area] = (await readyLayout(await fileWith(root, merger()))).areas
    expect([...area!.withoutFolder]).toEqual([["merger", { name: "Merger", audience: "shared", form: FREE }]])
    expect(area!.marks.size).toBe(0)
  })

  test("marks the folder where one is there", async () => {
    const root = await temporaryFolder()
    await makeFolders(root, "Projects/Merger")
    const [area] = (await readyLayout(await fileWith(root, merger({ audience: "restricted" })))).areas
    const id = await idOf(join(root, "Projects", "Merger"))
    expect([...area!.marks]).toEqual([[id, { name: "Merger", audience: "restricted", form: FREE }]])
    expect(area!.withoutFolder.size).toBe(0)
  })

  test("gives its own audience and form to the mark", async () => {
    const root = await temporaryFolder()
    const entry = merger({ audience: "restricted", form: { kept: ["plans"] } })
    const [area] = (await readyLayout(await fileWith(root, entry))).areas
    expect(area!.withoutFolder.get("merger")).toEqual({
      name: "Merger",
      audience: "restricted",
      form: { kept: ["plans"], required: [], other: [], free: false },
    })
  })

  test("takes no other value", async () => {
    const { file } = await deskOf([{ name: "Projects", projects: [merger({ folder: "gone" })] }])
    const [problem] = await problemsOf(file)
    expect([problem!.kind, problem!.where, problem!.detail]).toEqual([
      "wrong_value",
      "areas[0].projects[0].folder",
      'Invalid input: expected "none".',
    ])
  })

  test("is the same project as another of its name without a folder", async () => {
    const { file } = await deskOf([{ name: "Projects", projects: [merger(), merger({ name: "MERGER" })] }])
    const [problem, ...others] = await problemsOf(file)
    expect([problem!.kind, problem!.where, problem!.detail]).toEqual([
      "same_project",
      "areas[0].projects[1].name",
      '"MERGER" in "Projects" is the name of another entry.',
    ])
    expect(others).toEqual([])
  })

  test("is no place that open_places can name", async () => {
    const { file } = await deskOf([{ name: "Projects", projects: [merger()] }])
    const told = await refusal(openAs(file, { open_places: ["Projects/Merger"] }))
    expect(told.code).toBe("invalid_argument")
  })
})

describe("an entry without the key whose folder is gone", () => {
  test("stays invalid, and the refusal of a call says no more than before", async () => {
    const { file } = await deskOf([{ name: "Projects", projects: [{ name: "Merger" }] }], ["Projects"])
    expect(await placesOf(file)).toEqual(["project_folder areas[0].projects[0].name"])
    const told = await refusal(openAs(file))
    expect(told.code).toBe("layout_error")
    expect(told.details).toEqual({ reason: "invalid", problems: [{ kind: "project_folder", area: "Projects" }] })
    for (const word of ["Merger", "none", "record"]) expect(told.message).not.toContain(word)
  })
})
