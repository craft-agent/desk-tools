import { afterEach, describe, expect, test } from "bun:test"
import { refusal } from "../layout/desk.testing"
import { removeTemporaryFolders } from "../layout/load.testing"
import { cardDesk } from "./known.testing"
import { call, list, listedPaths } from "./read.testing"

afterEach(removeTemporaryFolders)

const SHOP = "github.com/acme/shop"

function desk() {
  return cardDesk(
    [{ name: "Projects" }],
    ["Projects/Acme", "Projects/Old", "Projects/Shop", "Projects/Web"],
    {
      "Projects/Acme": { repositories: ["github.com/acme"], organization: "Acme Holdings" },
      "Projects/Old": { repositories: ["github.com/acme/old"], status: "ended" },
      "Projects/Shop": { repositories: [SHOP], organization: "Beta Club" },
      "Projects/Web": { repositories: ["github.com/acme/web"], organization: "Acme Holdings" },
    },
    // A folder for clones that is not there: a list never asks.
    { clones: ["/nowhere-for-clones"] },
  )
}

describe("desk_project_read list of a repository", () => {
  test.each([
    SHOP,
    "GitHub.com/ACME/Shop",
    "https://github.com/acme/shop.git",
    "git@github.com:acme/shop.git",
    "https://jane:s3cret@github.com/acme/shop/pull/12?w=1#top",
  ])("gives the project that it belongs to for %s", async (repository) => {
    const { file } = await desk()
    expect(listedPaths(await list(file, { repository }))).toEqual(["Projects/Shop"])
  })

  test("gives the owner's project for one that nobody else names, and none for another", async () => {
    const { file } = await desk()
    expect(listedPaths(await list(file, { repository: "github.com/acme/kit" }))).toEqual(["Projects/Acme"])
    expect(await list(file, { repository: "github.com/beta/kit" })).toMatchObject({
      projects: [],
      projects_total: 0,
      ended_total: 0,
    })
  })

  test("leaves out an ended project as it does without", async () => {
    const { file } = await desk()
    const repository = "github.com/acme/old"
    expect(await list(file, { repository })).toMatchObject({ projects: [], projects_total: 0, ended_total: 1 })
    expect(listedPaths(await list(file, { repository, status: "all" }))).toEqual(["Projects/Old"])
  })

  test("is told among all projects before an organization narrows them", async () => {
    const { file } = await desk()
    const organization = "Acme Holdings"
    expect(listedPaths(await list(file, { organization, repository: SHOP }))).toEqual([])
    const web = { organization, repository: "github.com/acme/web" }
    expect(listedPaths(await list(file, web))).toEqual(["Projects/Web"])
  })

  test("holds a cursor against it, in any spelling", async () => {
    const { file } = await cardDesk([{ name: "Projects" }], ["Projects/Acme", "Projects/Shop"], {
      "Projects/Acme": { repositories: [SHOP] },
      "Projects/Shop": { repositories: [SHOP] },
    })
    const first = await list(file, { repository: SHOP, limit: 1 })
    const next = { limit: 1, cursor: first.cursor }
    const second = await list(file, { ...next, repository: "git@GITHUB.com:Acme/Shop.git" })
    expect([listedPaths(first), listedPaths(second)]).toEqual([["Projects/Acme"], ["Projects/Shop"]])
    for (const repository of ["github.com/acme/web", undefined]) {
      expect((await refusal(list(file, { ...next, repository }))).code).toBe("invalid_argument")
    }
  })

  test.each(["", "shop", "/srv/git/shop.git", "jane:s3cret@github.com:acme/shop"])(
    "refuses %j, which is no address, without quoting it",
    async (repository) => {
      const { file } = await desk()
      expect(await refusal(list(file, { repository }))).toEqual({
        code: "invalid_argument",
        message:
          "repository is no address of a repository. Give one such as github.com/acme/shop, or the URL of its remote.",
        details: undefined,
      })
    },
  )

  test("is no argument of view", async () => {
    const { file } = await desk()
    const args = { method: "view", project: "Acme", repository: SHOP }
    expect((await refusal(call(file, args))).code).toBe("invalid_argument")
  })

  test("says nothing of a hidden project that names it", async () => {
    const answers = []
    for (const there of [true, false]) {
      const entries = there ? [{ name: "Merger", audience: "restricted" }] : []
      const cards = {
        "Projects/Acme": { repositories: ["github.com/acme"] },
        ...(there && { "Projects/Merger": { repositories: [SHOP] } }),
      }
      const folders = ["Projects/Acme", ...(there ? ["Projects/Merger"] : [])]
      const { file } = await cardDesk([{ name: "Projects", projects: entries }], folders, cards)
      const { root: _root, left_out: _leftOut, ...told } = await list(file, { repository: SHOP })
      answers.push(JSON.stringify(told))
    }
    expect(answers[0]).toBe(answers[1]!)
    expect(answers[0]).toContain("Projects/Acme")
  })
})
