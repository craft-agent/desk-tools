import { afterEach, describe, expect, test } from "bun:test"
import { join } from "node:path"
import { openAs } from "../layout/desk.testing"
import { foldsCase, removeTemporaryFolders, temporaryFolder, withMode } from "../layout/load.testing"
import type { ToolOptions } from "../tool"
import { knownProjects, recordPlace } from "./known"
import { cardDesk, CARDS } from "./known.testing"

const FOLDS_CASE = await foldsCase(await temporaryFolder())
const ROOT = process.getuid?.() === 0

afterEach(removeTemporaryFolders)

/** Whose each name of an area is: the path, with `(folder)` where a folder takes it, or `-` where nothing is told. */
async function owners(file: string, names: string[], options: ToolOptions = {}, area = "Projects") {
  const desk = await openAs(file, options)
  const known = await knownProjects(desk)
  const found = desk.layout.areas.find(({ name }) => name === area)!
  return names.map((name) => {
    const owner = known.projectOf(found, name)
    return owner ? `${owner.path} ${owner.audience}${owner.folder ? " (folder)" : ""}` : "-"
  })
}

const entries = [
  { name: "Vault", audience: "restricted" },
  { name: "Gone", audience: "restricted", folder: "none" },
  { name: "Old Shop", folder: "none" },
  { name: "Flyer", audience: "public", folder: "none" },
]
const AREAS = [{ name: "Projects", projects: entries }, { name: "Open" }]

const mixed = () => cardDesk(AREAS, ["Projects/Acme", "Projects/Vault", "Open"])

describe("whose a record of a name is, whether or not one is there", () => {
  test("is the visible folder's, spelled so or meant", async () => {
    const { file } = await mixed()
    expect(await owners(file, ["Acme", "ACME"])).toEqual([
      "Projects/Acme private (folder)",
      "Projects/Acme private (folder)",
    ])
  })

  test("is the folder's in another spelling than the record that is there", async () => {
    const { file } = await cardDesk(AREAS, ["Projects/Acme", "Projects/Vault", "Open"], { "Projects/Acme": {} })
    expect(await owners(file, ["ACME"])).toEqual(["Projects/Acme private (folder)"])
  })

  test("is nobody's where it means a hidden folder or a closed entry", async () => {
    const { file } = await mixed()
    expect(await owners(file, ["Vault", "vault", "Gone", "gone"])).toEqual(["-", "-", "-", "-"])
  })

  test("needs an entry beside something closed", async () => {
    const { file } = await mixed()
    expect(await owners(file, ["Old Shop", "Flyer", "Merger"])).toEqual([
      "Projects/Old Shop private",
      "Projects/Flyer public",
      "-",
    ])
    expect(await owners(file, ["Merger"], {}, "Open")).toEqual(["Open/Merger private"])
  })

  test("is told to a caller that sees all", async () => {
    const { file } = await mixed()
    expect(await owners(file, ["Vault", "Gone", "Merger"], { clearance: "restricted" })).toEqual([
      "Projects/Vault restricted (folder)",
      "Projects/Gone restricted",
      "Projects/Merger private",
    ])
  })

  test("follows the area where that one is closed", async () => {
    const areas = [{ name: "Projects", audience: "restricted", projects: [{ name: "Flyer", audience: "public" }] }]
    const { file } = await cardDesk(areas, ["Projects/Flyer", "Projects/Acme"])
    expect(await owners(file, ["Flyer", "Acme", "Merger"])).toEqual(["Projects/Flyer public (folder)", "-", "-"])
  })

  test("is what the list of the known projects says of each record", async () => {
    const names = ["Acme", "Vault", "Gone", "Old Shop", "Merger"]
    const records = Object.fromEntries(names.map((name) => [`Projects/${name}`, {}]))
    const { file } = await cardDesk(AREAS, ["Projects/Acme", "Projects/Vault", "Open"], records)
    const desk = await openAs(file)
    const known = await knownProjects(desk)
    const told = names.flatMap((name) => known.projectOf(desk.layout.areas[0]!, name)?.path ?? [])
    expect(known.projects.map(({ path }) => path)).toEqual(told)
  })

  test.skipIf(ROOT)("is nobody's in an area that cannot be listed", async () => {
    const { root, file } = await cardDesk([{ name: "Projects" }], ["Projects"])
    await withMode(join(root, "Projects"), 0o100, async () => {
      expect(await owners(file, ["Acme"])).toEqual(["-"])
    })
  })

  test.skipIf(FOLDS_CASE)("leaves a second record of one folder to a project without one", async () => {
    const records = { "Projects/ACME": {}, "Projects/Acme": {} }
    const { file } = await cardDesk([{ name: "Projects" }], ["Projects/Acme"], records)
    expect(await owners(file, ["Acme", "ACME"])).toEqual(["Projects/Acme private (folder)", "Projects/ACME private"])
  })
})

describe("the place of a record", () => {
  test("is an area of the layout and a name that a project can have, with .json", async () => {
    const { file } = await cardDesk([{ name: "Projects" }], [], {}, { trash: { folder: "bin" } })
    const desk = await openAs(file)
    const placed = (path: string) => {
      const place = recordPlace(desk, path.split("/"))
      return place && `${place.area.name} ${place.name}`
    }
    expect(["Projects/Acme.json", "projects/Old Shop.json"].map(placed)).toEqual(["Projects Acme", "Projects Old Shop"])
    const none = [
      "Projects",
      "Projects/",
      "Projects/Acme",
      "Projects/Acme.JSON",
      "Projects/Acme .json",
      "Projects/.json",
      "Projects/.Acme.json",
      "Projects/bin",
      "Projects/Acme.json/a",
      "Projects/Work/Acme.json",
      "../Acme.json",
      "Work/Acme.json",
      `${CARDS}/Projects/Acme.json`,
    ]
    expect(none.map(placed)).toEqual(none.map(() => undefined))
  })
})
