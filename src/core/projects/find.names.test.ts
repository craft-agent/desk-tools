import { afterEach, describe, expect, test } from "bun:test"
import { readItemPath } from "../items/places"
import { openAs, refusal } from "../layout/desk.testing"
import { removeTemporaryFolders } from "../layout/load.testing"
import { findProject } from "./find"
import { cardDesk } from "./known.testing"

afterEach(removeTemporaryFolders)

async function shop() {
  const areas = [{ name: "Projects" }, { name: "Home" }, { name: "Vault", audience: "restricted" }]
  const folders = ["Projects/Acme", "Projects/Beta", "Home/Garden", "Vault/Acme Secret"]
  return cardDesk(areas, folders, {
    "Projects/Acme": { names: ["Acme Garden Shop", "AGS", "AC/DC", "Beta", "Twin", "Ledger"] },
    "Projects/Beta": { names: ["Twin", "Projects/Acme", "Home/Allotment", "Home/Nursery", "Shared"] },
    "Projects/OldShop": { names: ["Old Shop", "OS", "Ledger"] },
    "Home/Garden": { names: ["Allotment"] },
    "Home/Older Shop": { names: ["OS"] },
    "Vault/Acme Secret": { names: ["Shared"] },
  })
}

/** The path of the project a name means, or what the refusal says of it. */
async function meaning(file: string, name: string): Promise<unknown> {
  const desk = await openAs(file)
  return findProject(desk, name).then(
    ({ path }) => path,
    async () => (await refusal(findProject(desk, name))).details,
  )
}

const ambiguous = (...projects: string[]) => ({ reason: "ambiguous", projects })
const withoutFolder = (...projects: string[]) => ({ reason: "without_folder", projects })
const UNKNOWN = expect.objectContaining({ reason: "unknown_project" })

describe("a name", () => {
  test.each<[string, string, unknown]>([
    ["of a folder", "acme", "Projects/Acme"],
    ["of a record", "AGS", "Projects/Acme"],
    ["in another case", "ags", "Projects/Acme"],
    ["in full-width letters", "ＡＧＳ", "Projects/Acme"],
    ["with runs of spaces", "  acme   garden　shop ", "Projects/Acme"],
    ["with a slash in it", "AC/DC", "Projects/Acme"],
    ["with a slash and its area in front", "projects/AC/DC", "Projects/Acme"],
    ["with its area in front", "Projects/AGS", "Projects/Acme"],
    ["with another area in front", "Home/AGS", UNKNOWN],
    ["that is a part of one", "Garden Shop", UNKNOWN],
    ["that is a folder's and in the record of another", "Beta", ambiguous("Projects/Acme", "Projects/Beta")],
    ["in two records", "Twin", ambiguous("Projects/Acme", "Projects/Beta")],
    ["that is a path, whatever a record says", "Projects/Acme", "Projects/Acme"],
    ["that is a path of no folder, in a record", "Home/Nursery", "Projects/Beta"],
    [
      "that a record gives whole and another under its area",
      "Home/Allotment",
      ambiguous("Projects/Beta", "Home/Garden"),
    ],
    ["shared with a hidden project", "Shared", "Projects/Beta"],
    ["shared with a project without a folder", "Ledger", "Projects/Acme"],
    ["of a project without a folder", "oldshop", withoutFolder("Projects/OldShop")],
    ["that a record alone gives", "OS", withoutFolder("Projects/OldShop", "Home/Older Shop")],
    ["of one without a folder, with its area", "Home/OS", withoutFolder("Home/Older Shop")],
    ["that is the path of one without a folder", "Projects/OldShop", withoutFolder("Projects/OldShop")],
    ["of nothing", "", UNKNOWN],
    ["of spaces", "   ", UNKNOWN],
  ])("%s: %j", async (_, name, expected) => {
    const { file } = await shop()
    expect(await meaning(file, name)).toEqual(expected)
  })

  test("of a project without a folder is refused with its paths", async () => {
    const { file } = await shop()
    expect(await refusal(findProject(await openAs(file), "Old Shop"))).toEqual({
      code: "not_found",
      message: 'No project called "Old Shop" has a folder on the desk. Recorded without one: Projects/OldShop.',
      details: { reason: "without_folder", projects: ["Projects/OldShop"] },
    })
  })

  test("of several projects is refused with the paths of all of them", async () => {
    const { file } = await shop()
    expect(await refusal(findProject(await openAs(file), "twin"))).toEqual({
      code: "invalid_argument",
      message: '"twin" is the name of several projects: Projects/Acme, Projects/Beta. Give one of these paths.',
      details: ambiguous("Projects/Acme", "Projects/Beta"),
    })
  })

  test("nobody has is refused as on a desk without records", async () => {
    const { file } = await shop()
    expect(await refusal(findProject(await openAs(file), "Nobody"))).toEqual({
      code: "not_found",
      message: 'There is no project "Nobody" that this caller may see.',
      details: {
        reason: "unknown_project",
        projects: ["Projects/Acme", "Projects/Beta", "Home/Garden"],
        projects_total: 3,
      },
    })
  })
})

describe("a path into the desk", () => {
  test.each([
    ["Projects/AGS/docs/plan.md", "Projects/Acme/docs/plan.md", "Projects/Acme"],
    ["projects/ＡＧＳ", "Projects/Acme", "Projects/Acme"],
    ["home/nursery/drafts", "Projects/Beta/drafts", "Projects/Beta"],
    ["projects/ACME/Docs", "projects/ACME/Docs", "Projects/Acme"],
  ])("%s comes back as %s", async (given, real, project) => {
    const { file } = await shop()
    const read = await readItemPath(await openAs(file), given)
    expect([read.parts.join("/"), read.project?.path]).toEqual([real, project])
  })

  test("to a project without a folder is refused", async () => {
    const { file } = await shop()
    const told = await refusal(readItemPath(await openAs(file), "Projects/OS/docs/plan.md"))
    expect(told.details).toEqual(withoutFolder("Projects/OldShop"))
  })
})
