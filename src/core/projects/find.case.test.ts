import { afterEach, describe, expect, test } from "bun:test"
import { openAs, refusal } from "../layout/desk.testing"
import { foldsCase, removeTemporaryFolders, temporaryFolder } from "../layout/load.testing"
import type { AreaProjects, Project } from "../layout/desk"
import { findProject, projectsNamed } from "./find"
import { claimRecords, type KnownProject } from "./known"
import { cardDesk, known, leftOutOf, pathsOf } from "./known.testing"

const FOLDS_CASE = await foldsCase(await temporaryFolder())

afterEach(removeTemporaryFolders)

const projectOf = (name: string) => ({ name, area: "Projects", path: `Projects/${name}` }) as Project

/** Which folder each record goes to, `""` for none, on a volume that keeps these spellings apart. */
function claimed(folders: string[], records: string[], hidden: string[] = []) {
  const entry = { projects: folders.map(projectOf), hidden: new Set(hidden) } as unknown as AreaProjects
  const listed = records.map((name) => ({ name, file: name, at: name }))
  const { byFolder, alone, leftOut } = claimRecords(entry, listed)
  const owned = [...byFolder].map(([project, record]) => `${record.name} of ${project.name}`)
  return [...owned, ...alone.map((record) => `${record.name} of none`), ...(leftOut ? ["left out"] : [])]
}

describe("whose a record is", () => {
  test.each<[string, string[], string[], string[], string[]]>([
    ["the folder spelled like it", ["Acme", "ACME"], ["ACME"], [], ["ACME of ACME"]],
    ["the only one that means it", ["Acme"], ["ACME"], [], ["ACME of Acme"]],
    ["the one of two that has none", ["Acme", "ACME"], ["Acme", "acme"], [], ["Acme of Acme", "acme of ACME"]],
    ["nobody's, between two folders", ["Acme", "ACME"], ["acme"], [], ["acme of none"]],
    ["nobody's, where the folder has its own", ["Acme"], ["Acme", "ACME"], [], ["Acme of Acme", "ACME of none"]],
    ["the first's of two that mean one folder", ["Acme"], ["ACME", "acme"], [], ["ACME of Acme", "acme of none"]],
    ["left out where it means a hidden folder", ["Acme"], ["acme"], ["ACME"], ["left out"]],
    ["left out where it is a hidden folder's", ["Acme"], ["ACME"], ["ACME"], ["left out"]],
    ["seen where a seen folder is spelled like it", ["Acme"], ["Acme"], ["ACME"], ["Acme of Acme"]],
  ])("is %s", (_, folders, records, hidden, expected) => {
    expect(claimed(folders, records, hidden)).toEqual(expected)
  })
})

test("takes the one spelled as given among two records without a folder", () => {
  const of = (name: string): KnownProject => ({ name, area: "Projects", path: `Projects/${name}`, audience: "private" })
  const both = [of("ACME"), of("Acme")]
  expect(projectsNamed(both, "Acme").map(({ name }) => name)).toEqual(["Acme"])
  expect(projectsNamed(both, "acme").map(({ name }) => name)).toEqual(["ACME", "Acme"])
})

describe.skipIf(FOLDS_CASE)("on a volume that tells case apart", () => {
  const twins = (projects: unknown[] = []) =>
    cardDesk([{ name: "Projects", projects }], ["Projects/Acme", "Projects/acme"], {
      "Projects/Acme": { names: ["Big"] },
      "Projects/acme": { names: ["Small"] },
    })

  test("has each of two folders its own record", async () => {
    const { file } = await twins()
    expect((await findProject(await openAs(file), "big")).path).toBe("Projects/Acme")
    expect((await findProject(await openAs(file), "small")).path).toBe("Projects/acme")
    expect((await findProject(await openAs(file), "acme")).path).toBe("Projects/acme")
    expect((await refusal(findProject(await openAs(file), "ACME"))).details).toMatchObject({ reason: "ambiguous" })
  })

  test("leaves out the record of the hidden one of the two", async () => {
    const { file } = await twins([{ name: "acme", audience: "restricted" }])
    const found = await known(file)
    expect([pathsOf(found), leftOutOf(found)]).toEqual([["Projects/Acme"], ["Projects"]])
    expect((await refusal(findProject(await openAs(file), "Small"))).details).toMatchObject({
      reason: "unknown_project",
    })
  })
})
