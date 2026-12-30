import { afterEach, describe, expect, test } from "bun:test"
import { symlink } from "node:fs/promises"
import { join } from "node:path"
import type { ProjectForm } from "./check"
import {
  idOf,
  layoutFile,
  makeFolders,
  placesOf,
  readyLayout,
  removeTemporaryFolders,
  smallest,
  temporaryFolder,
} from "./load.testing"

afterEach(removeTemporaryFolders)

/** The full example of the format; `home` replaces the form of the area `Home`. */
function full(root: string, home: Record<string, unknown>) {
  return {
    version: 1,
    root,
    drafts: { folder: "drafts", audience: "private" },
    inbox: { folder: "inbox", audience: "restricted" },
    trash: { folder: ".trash" },
    guide: "AGENTS.md",
    form: { kept: ["docs", "data"], required: ["docs"], other: ["README.md"] },
    areas: [
      { name: "Projects" },
      {
        name: "Home",
        audience: "restricted",
        form: home,
        projects: [
          { name: "Garden", audience: "private" },
          { name: "Archive", form: "free" },
        ],
      },
    ],
  }
}

describe("loadLayout on a valid file", () => {
  test("gives the smallest file its defaults", async () => {
    const root = await temporaryFolder()
    const file = await layoutFile(smallest(root))
    expect(await readyLayout(file)).toEqual({
      file,
      root,
      givenRoot: root,
      folders: { drafts: "drafts", inbox: "inbox", trash: ".trash" },
      guide: "AGENTS.md",
      audiences: { drafts: "private", inbox: "private" },
      areas: [],
      clones: [],
    })
  })

  test("inherits audiences and forms key by key in the full example", async () => {
    const root = await temporaryFolder()
    await makeFolders(root, "Home/Garden", "Home/Archive")
    const file = await layoutFile(full(root, { kept: ["plans"], required: [] }))
    const layout = await readyLayout(file)
    const desk: ProjectForm = { kept: ["docs", "data"], required: ["docs"], other: ["README.md"], free: false }
    const home: ProjectForm = { kept: ["plans"], required: [], other: ["README.md"], free: false }

    expect(layout.audiences).toEqual({ drafts: "private", inbox: "restricted" })
    const [projects, area] = layout.areas
    expect(projects).toEqual({
      name: "Projects",
      path: join(root, "Projects"),
      there: false,
      id: undefined,
      audience: "private",
      form: desk,
      marks: new Map(),
      withoutFolder: new Map(),
    })
    expect(area).toMatchObject({ name: "Home", there: true, audience: "restricted", form: home })
    expect(area!.marks).toEqual(
      new Map([
        [await idOf(join(root, "Home/Garden")), { name: "Garden", audience: "private", form: home }],
        [
          await idOf(join(root, "Home/Archive")),
          { name: "Archive", audience: "restricted", form: { ...home, free: true } },
        ],
      ]),
    )
  })

  test("refuses the example whose area inherits a required folder that it does not keep", async () => {
    const root = await temporaryFolder()
    await makeFolders(root, "Home/Garden", "Home/Archive")
    const file = await layoutFile(full(root, { kept: ["plans"] }))
    expect(await placesOf(file)).toEqual(["bad_form areas[1].form"])
  })

  test("takes the guide the file names", async () => {
    const file = await layoutFile(smallest(await temporaryFolder(), { guide: "GUIDE.md" }))
    expect((await readyLayout(file)).guide).toBe("GUIDE.md")
  })

  test("follows a link to the file", async () => {
    const file = await layoutFile(smallest(await temporaryFolder()))
    const link = join(await temporaryFolder(), "linked.json")
    await symlink(file, link)
    expect((await readyLayout(link)).file).toBe(link)
  })

  test("gives the real path of a root that is a link, and the path the file gives", async () => {
    const root = await temporaryFolder()
    const link = join(await temporaryFolder(), "desk")
    await symlink(root, link)
    expect(await readyLayout(await layoutFile(smallest(link)))).toMatchObject({ root, givenRoot: link })
  })
})
