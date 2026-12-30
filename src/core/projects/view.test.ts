import { afterEach, describe, expect, test } from "bun:test"
import { AUDIENCE_SEEN_BY } from "../layout/audience"
import { refusal } from "../layout/desk.testing"
import { removeTemporaryFolders } from "../layout/load.testing"
import { cardDesk, CARDS } from "./known.testing"
import { ACME, SHOP_PATHS, shopDesk, view } from "./read.testing"

afterEach(removeTemporaryFolders)

const seen = { audience: "private", seen_by: AUDIENCE_SEEN_BY.private }

const VIEWED = {
  path: "Projects/Acme",
  ...seen,
  has_folder: true,
  record: "there",
  record_file: `${CARDS}/Projects/Acme.json`,
  ...ACME,
  other_keys: ["colour"],
}

describe("desk_project_read view", () => {
  test.each(["Acme", "ACME", "Projects/Acme", "Acme Garden Shop", "ags", "Projects/AGS"])(
    "finds a project by %s and gives it whole",
    async (name) => {
      const { root, file } = await shopDesk()
      expect(await view(file, name)).toStrictEqual({ root, project: VIEWED })
    },
  )

  test.each(["OldShop", "The Old One", "Projects/OldShop"])("finds one without a folder by %s", async (name) => {
    const { file } = await shopDesk()
    expect((await view(file, name)).project).toStrictEqual({
      path: "Projects/OldShop",
      ...seen,
      has_folder: false,
      record: "there",
      record_file: `${CARDS}/Projects/OldShop.json`,
      names: ["The Old One"],
      status: "ended",
      organization: "ACME  holdings",
    })
  })

  test("says where a broken record is wrong", async () => {
    const { file } = await shopDesk()
    expect((await view(file, "Shed")).project).toStrictEqual({
      path: "Projects/Shed",
      ...seen,
      has_folder: true,
      record: "broken",
      record_file: `${CARDS}/Projects/Shed.json`,
      problems: [{ kind: "not_json", detail: expect.any(String) }],
    })
  })

  test("gives the place of what is wrong in the file", async () => {
    const { file } = await cardDesk([{ name: "Projects" }], ["Projects/Acme"], {
      "Projects/Acme": { links: [{ url: "ftp://acme.example/" }] },
    })
    expect((await view(file, "Acme")).project.problems).toEqual([
      { kind: "wrong_value", where: "links[0].url", detail: "It is no http or https address." },
    ])
  })

  test("gives a project without a record as its folder alone", async () => {
    const { file } = await shopDesk()
    expect((await view(file, "Ledger")).project).toStrictEqual({
      path: "Projects/Ledger",
      ...seen,
      has_folder: true,
      record: "none",
    })
  })
})

describe("desk_project_read view of a name that is not one project's", () => {
  test("refuses one that several have, with their paths", async () => {
    const { file } = await cardDesk([{ name: "Projects" }], ["Projects/Acme", "Projects/Shop"], {
      "Projects/Shop": { names: ["Acme"] },
      "Projects/Old": { names: ["acme"] },
    })
    const paths = ["Projects/Acme", "Projects/Old", "Projects/Shop"]
    expect(await refusal(view(file, "Acme"))).toEqual({
      code: "invalid_argument",
      message: `"Acme" is the name of several projects: ${paths.join(", ")}. Give one of these paths.`,
      details: { reason: "ambiguous", projects: paths },
    })
  })

  test.each(["Nobody", "Acme Garden", "", "Projects/"])("refuses %j as unknown", async (name) => {
    const { file } = await shopDesk()
    const unread = `${CARDS}/Projects/Shed.json`
    expect(await refusal(view(file, name))).toEqual({
      code: "not_found",
      message:
        `There is no project "${name}" that this caller may see. ` +
        `These records cannot be read, and the name can stand in one of them: ${unread}.`,
      details: { reason: "unknown_project", projects: SHOP_PATHS, projects_total: 5, unread_records: [unread] },
    })
  })

  test("says that it is the name of an organization, as the record spells it", async () => {
    const { file } = await shopDesk()
    const told = await refusal(view(file, "beta  club"))
    expect(told.message).toEndWith(" It is the name of an organization: list its projects with organization.")
    expect(told.details).toMatchObject({ reason: "unknown_project", organization: "Beta Club" })
  })

  test("takes the name of a project over that of an organization", async () => {
    const { file } = await cardDesk([{ name: "Projects" }], ["Projects/Acme"], {
      "Projects/Acme": { organization: "Acme" },
    })
    expect((await view(file, "Acme")).project.path).toBe("Projects/Acme")
  })
})
