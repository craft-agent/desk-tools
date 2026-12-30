import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, rename, rm, stat, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { findProject } from "../projects/find"
import { leftOut, listProjects, type Desk } from "./desk"
import { listed, openAs, refusal } from "./desk.testing"
import { deskOf, foldsCase, placesOf, removeTemporaryFolders, temporaryFolder } from "./load.testing"

const STALE = { code: "stale", message: "The desk changed while it was read. Call again.", details: undefined }

afterEach(removeTemporaryFolders)

const marked = (name: string) => [{ name: "Projects", projects: [{ name, audience: "restricted" }] }]

/** Whether the volume of a folder takes the composed and the decomposed form of a name for one. */
async function joinsForms(folder: string): Promise<boolean> {
  await mkdir(join(folder, "probe-\u00e9"))
  try {
    await stat(join(folder, "probe-e\u0301"))
    return true
  } catch {
    return false
  }
}

/** What a caller is told of a name, with the name it asked for put aside. */
async function answerFor(desk: Desk, name: string) {
  const told = await refusal(findProject(desk, name))
  return { ...told, message: told.message.replace(`"${name}"`, '"<name>"') }
}

const SPELLINGS = [
  { kind: "case", onDisk: "Acme", inLayout: "ACME", joins: foldsCase },
  { kind: "Unicode form", onDisk: "Caf\u00e9", inLayout: "Cafe\u0301", joins: joinsForms },
]

describe("a mark belongs to a folder and not to a spelling", () => {
  for (const { kind, onDisk, inLayout, joins } of SPELLINGS) {
    test(`hides a folder that the layout marks in another ${kind}`, async () => {
      const { file } = await deskOf(marked(inLayout), [`Projects/${onDisk}`, "Projects/Other"])
      if (!(await joins(await temporaryFolder()))) {
        expect(await placesOf(file)).toEqual(["project_folder areas[0].projects[0].name"])
        return
      }
      const desk = await openAs(file)
      expect(await listed(desk)).toEqual({ Projects: ["Other"] })
      const nobody = await answerFor(desk, "Nobody")
      expect(nobody.code).toBe("not_found")
      for (const name of [onDisk, inLayout, `Projects/${onDisk.toLowerCase()}`]) {
        expect(await answerFor(desk, name)).toEqual(nobody)
      }
    })
  }
})

/** An open desk with one restricted project, `Projects/Secret`, beside an unmarked one. */
async function openMarked() {
  const { root, file } = await deskOf(marked("Secret"), ["Projects/Secret", "Projects/Other"])
  return { root, desk: await openAs(file), aside: await temporaryFolder() }
}

describe("a mark that the listing does not meet", () => {
  const changes: Record<string, (root: string, aside: string) => Promise<void>> = {
    "its folder was replaced by a new one of the name": async (root, aside) => {
      await rename(join(root, "Projects", "Secret"), join(aside, "Secret"))
      await mkdir(join(root, "Projects", "Secret"))
    },
    "its folder was renamed": (root) => rename(join(root, "Projects", "Secret"), join(root, "Projects", "Plot")),
    "its folder was renamed and a new one made under the name": async (root) => {
      await rename(join(root, "Projects", "Secret"), join(root, "Projects", "Secret-old"))
      await mkdir(join(root, "Projects", "Secret"))
    },
    "its folder is gone": (root) => rm(join(root, "Projects", "Secret"), { recursive: true }),
    "its area is gone": (root) => rm(join(root, "Projects"), { recursive: true }),
    "its area became a file": async (root) => {
      await rm(join(root, "Projects"), { recursive: true })
      await writeFile(join(root, "Projects"), "")
    },
  }

  for (const [what, change] of Object.entries(changes)) {
    test(`fails the call as stale, naming nothing, where ${what}`, async () => {
      const { root, desk, aside } = await openMarked()
      await change(root, aside)
      expect(await refusal(listProjects(desk))).toEqual(STALE)
      expect(await refusal(findProject(desk, "Other"))).toEqual(STALE)
      expect(await refusal(findProject(desk, "Secret"))).toEqual(STALE)
    })
  }
})

test("a folder that appears for a project without one fails the call as stale, and is marked from the next on", async () => {
  const areas = [{ name: "Projects", projects: [{ name: "Merger", audience: "restricted", folder: "none" }] }]
  const { root, file } = await deskOf(areas, ["Projects/Other"])
  const desk = await openAs(file)
  expect(await listed(desk)).toEqual({ Projects: ["Other"] })
  await mkdir(join(root, "Projects", "Merger"))
  expect(await refusal(listProjects(desk))).toEqual(STALE)
  expect(await refusal(findProject(desk, "Other"))).toEqual(STALE)
  expect(await listed(await openAs(file))).toEqual({ Projects: ["Other"] })
})

describe("one folder in two areas", () => {
  test("has its mark in both, and an unmarked one the audience of each", async () => {
    const { desk } = await openMarked()
    const [first] = desk.layout.areas
    const second = { ...first!, name: "Mirror", audience: "public" as const, marks: new Map() }
    const twice = { ...desk, layout: { ...desk.layout, areas: [first!, second] } }
    expect(await listed(twice)).toEqual({ Projects: ["Other"], Mirror: ["Other"] })
    const areas = await listProjects(twice)
    expect(areas.flatMap(({ projects }) => projects.map(({ audience }) => audience))).toEqual(["private", "public"])
    expect(leftOut(twice, areas)).toEqual(["Projects", "Mirror"])
  })
})
