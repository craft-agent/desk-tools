import { afterEach, describe, expect, test } from "bun:test"
import { symlink } from "node:fs/promises"
import { join } from "node:path"
import {
  layoutFile,
  makeFolders,
  placesOf,
  problemsOf,
  removeTemporaryFolders,
  smallest,
  temporaryFolder,
  withAreas,
} from "./load.testing"
import { publicProblems } from "./problems"

afterEach(removeTemporaryFolders)

async function placesWith(changes: Record<string, unknown>): Promise<string[]> {
  return placesOf(await layoutFile(smallest(await temporaryFolder(), changes)))
}

describe("loadLayout on a file of the wrong shape", () => {
  test("refuses another version and judges nothing else of it", async () => {
    expect(await placesWith({ version: 2, extra: true, areas: "none" })).toEqual(["unknown_version version"])
  })

  test("gives a version that is no number as a wrong value", async () => {
    expect(await placesWith({ version: "1" })).toEqual(["wrong_value version"])
  })

  test("gives one problem for each unknown key, at any depth", async () => {
    const places = await placesWith({
      extra: 1,
      other: 2,
      drafts: { folder: "drafts", name: "x" },
      trash: { folder: ".trash", audience: "private" },
    })
    expect(places.sort()).toEqual([
      "unknown_key drafts.name",
      "unknown_key extra",
      "unknown_key other",
      "unknown_key trash.audience",
    ])
  })

  test("tells an unknown key in a project's form from a wrong value beside it", async () => {
    const projects = [
      { name: "Acme", form: { kept: 1, keep: [] } },
      { name: "Garden", form: "fixed" },
    ]
    const problems = await problemsOf(
      await layoutFile(smallest(await temporaryFolder(), { areas: [{ name: "Projects", projects }] })),
    )
    expect(problems.map(({ kind, where, area }) => [kind, where, area])).toEqual([
      ["wrong_value", "areas[0].projects[0].form.kept", "Projects"],
      ["unknown_key", "areas[0].projects[0].form.keep", "Projects"],
      ["wrong_value", "areas[0].projects[1].form", "Projects"],
    ])
  })

  test("refuses a __proto__ key like any other unknown one", async () => {
    const text = JSON.stringify(smallest(await temporaryFolder())).replace("{", '{"__proto__":{},')
    expect(await placesOf(await layoutFile(text))).toEqual(["unknown_key __proto__"])
  })

  test("names no area for a problem in one whose name is no plain name", async () => {
    const file = await layoutFile(smallest(await temporaryFolder(), { areas: [{ name: "a/b", extra: 1 }] }))
    const [problem] = await problemsOf(file)
    expect(problem).not.toHaveProperty("area")
  })
})

describe("loadLayout on a key given twice", () => {
  test("gives one problem for each, with the area, beside the other problems", async () => {
    const root = await temporaryFolder()
    await makeFolders(root, "Projects")
    const projects = `[{"name":"Acme","audience":"restricted","audience":"public"}]`
    const text = withAreas(root, `{"name":"Projects","projects":${projects}}`).replace("{", '{"version":1,"extra":1,')
    const problems = await problemsOf(await layoutFile(text))
    expect(problems.map(({ kind, where, area }) => [kind, where, area])).toEqual([
      ["same_key", "version", undefined],
      ["same_key", "areas[0].projects[0].audience", "Projects"],
      ["unknown_key", "extra", undefined],
    ])
    expect(problems[1]!.detail).toBe('The key "audience" is given twice; only the last would count.')
  })

  test("refuses it in a file that has nothing else wrong", async () => {
    const root = await temporaryFolder()
    const text = JSON.stringify(smallest(root)).replace('"folder":"inbox"', '"folder":"in","folder":"inbox"')
    expect(await placesOf(await layoutFile(text))).toEqual(["same_key inbox.folder"])
  })

  test("names no area whose name is no plain name", async () => {
    const root = await temporaryFolder()
    const [problem] = await problemsOf(await layoutFile(withAreas(root, '{"name":"a/b","name":"a/b"}')))
    expect(problem).toMatchObject({ kind: "same_key" })
    expect(problem).not.toHaveProperty("area")
  })
})

describe("loadLayout on names, forms and folders", () => {
  test("refuses a root that is relative or not there", async () => {
    const root = await temporaryFolder()
    for (const wrong of ["Desk", join(root, "gone")]) {
      expect(await placesOf(await layoutFile(smallest(wrong)))).toEqual(["root root"])
    }
  })

  test("refuses an area that is a link or a file", async () => {
    const root = await temporaryFolder()
    await makeFolders(root, "Projects")
    await symlink(join(root, "Projects"), join(root, "Linked"))
    await symlink(join(root, "gone"), join(root, "Dangling"))
    const file = await layoutFile(
      smallest(root, { areas: [{ name: "Linked" }, { name: "Dangling" }, { name: "Projects" }] }),
    )
    expect(await placesOf(file)).toEqual(["area_folder areas[0].name", "area_folder areas[1].name"])
  })

  test("gives every problem of one file together", async () => {
    const root = await temporaryFolder()
    await makeFolders(root, "Home")
    await symlink(join(root, "Home"), join(root, "Linked"))
    const file = await layoutFile(
      smallest(root, {
        inbox: { folder: "Drafts" },
        form: { required: ["docs"] },
        areas: [{ name: "Linked" }, { name: "Home", projects: [{ name: ".." }, { name: "Acme" }] }],
      }),
    )
    const problems = await problemsOf(file)
    expect(problems.map(({ kind }) => kind)).toEqual([
      "same_name",
      "bad_form",
      "bad_name",
      "area_folder",
      "project_folder",
    ])
    expect(publicProblems(problems)).toEqual([
      { kind: "same_name" },
      { kind: "bad_form" },
      { kind: "bad_name", area: "Home" },
      { kind: "area_folder", area: "Linked" },
      { kind: "project_folder", area: "Home" },
    ])
  })
})
