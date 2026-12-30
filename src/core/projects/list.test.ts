import { afterEach, describe, expect, test } from "bun:test"
import { refusal } from "../layout/desk.testing"
import { removeTemporaryFolders } from "../layout/load.testing"
import { cardDesk, CARDS } from "./known.testing"
import { ACME, list, listedPaths, SHOP_PATHS, shopDesk, tool } from "./read.testing"

afterEach(removeTemporaryFolders)

const { links: _links, ...ACME_ROW } = ACME

const row = (path: string, changes: Record<string, unknown> = {}) => ({
  path,
  audience: "private",
  has_folder: true,
  record: "none",
  ...changes,
})

const ROWS = {
  acme: row("Projects/Acme", { record: "there", ...ACME_ROW }),
  ledger: row("Projects/Ledger"),
  oldShop: row("Projects/OldShop", {
    has_folder: false,
    record: "there",
    names: ["The Old One"],
    status: "ended",
    organization: "ACME  holdings",
  }),
  shed: row("Projects/Shed", {
    record: "broken",
    problems: [{ kind: "not_json", detail: expect.any(String) }],
  }),
  garden: row("Work/Garden", { record: "there", status: "active", organization: "Beta Club" }),
}

const ACTIVE = ["Projects/Acme", "Projects/Ledger", "Projects/Shed", "Work/Garden"]

const SHED_FILE = `${CARDS}/Projects/Shed.json`

const unknownOrganization = (name: string, organizations: string[], unread: string[] = []) => ({
  code: "not_found",
  message:
    `No project that this caller may see belongs to "${name}".` +
    (unread.length > 0
      ? ` These records cannot be read, and the organization can stand in one of them: ${unread.join(", ")}.`
      : ""),
  details: {
    reason: "unknown_organization",
    organizations,
    organizations_total: organizations.length,
    ...(unread.length > 0 && { unread_records: unread }),
  },
})

describe("desk_project_read list", () => {
  test("is a read of the toolset projects", () => {
    expect(tool).toMatchObject({ id: "desk_project_read", class: "read", toolset: "projects" })
  })

  test("gives the projects that are going on, with a record or without, and counts the ended", async () => {
    const { root, file } = await shopDesk()
    expect(await list(file)).toStrictEqual({
      root,
      records_folder: CARDS,
      projects: [ROWS.acme, ROWS.ledger, ROWS.shed, ROWS.garden],
      projects_total: 4,
      ended_total: 1,
      unread_records: [SHED_FILE],
      unread_records_total: 1,
      left_out: [],
    })
  })

  test.each([
    ["active", ACTIVE],
    ["ended", ["Projects/OldShop"]],
    ["all", SHOP_PATHS],
  ])("keeps those of the status %s and counts none as left out", async (status, paths) => {
    const { file } = await shopDesk()
    const result = await list(file, { status })
    expect([listedPaths(result), result.projects_total, result.ended_total]).toEqual([paths, paths.length, undefined])
  })

  test("gives a project without a folder as one that has a record alone", async () => {
    const { file } = await shopDesk()
    expect((await list(file, { status: "ended" })).projects).toStrictEqual([ROWS.oldShop])
  })

  test("orders the rows by path across areas", async () => {
    const { file } = await cardDesk([{ name: "Work" }, { name: "Home" }], ["Work/Acme", "Home/Beta"])
    expect(listedPaths(await list(file))).toEqual(["Home/Beta", "Work/Acme"])
  })
})

describe("desk_project_read list of an organization", () => {
  test("keeps those whose records give it, in any spelling, and counts the ended among them", async () => {
    const { file } = await shopDesk()
    const result = await list(file, { organization: "acme holdings" })
    expect([listedPaths(result), result.projects_total, result.ended_total]).toEqual([["Projects/Acme"], 1, 1])
    const other = await list(file, { organization: "Beta Club" })
    expect([listedPaths(other), other.ended_total]).toEqual([["Work/Garden"], 0])
  })

  test("together with a status keeps those of both", async () => {
    const { file } = await shopDesk()
    const result = await list(file, { organization: "Ａcme Holdings", status: "ended" })
    expect(listedPaths(result)).toEqual(["Projects/OldShop"])
    expect(listedPaths(await list(file, { organization: "Beta Club", status: "ended" }))).toEqual([])
  })

  test("refuses one that no project has, naming those there are by their first spelling", async () => {
    const { file } = await shopDesk()
    expect(await refusal(list(file, { organization: "Acme Hldgs" }))).toEqual(
      unknownOrganization("Acme Hldgs", ["Acme Holdings", "Beta Club"], [SHED_FILE]),
    )
    expect(await refusal(list(file, { organization: "" }))).toEqual(
      unknownOrganization("", ["Acme Holdings", "Beta Club"], [SHED_FILE]),
    )
  })

  test("says nothing of records that cannot be read where there are none", async () => {
    const { file } = await cardDesk([{ name: "Projects" }], ["Projects/Acme"], { "Projects/Acme": ACME })
    expect(await refusal(list(file, { organization: "Beta" }))).toEqual(unknownOrganization("Beta", ["Acme Holdings"]))
    expect(await list(file, { organization: "Acme Holdings" })).not.toHaveProperty("unread_records")
  })

  test("names the broken records, whose organization nobody knows", async () => {
    const { file } = await shopDesk()
    const { unread_records, unread_records_total } = await list(file, { organization: "Beta Club" })
    expect([unread_records, unread_records_total]).toEqual([[SHED_FILE], 1])
  })

  test("names at most 100 of them, in order, with the number of all", async () => {
    const names = Array.from({ length: 101 }, (_, at) => `Club ${String(at).padStart(3, "0")}`)
    const records = Object.fromEntries(names.map((name) => [`Projects/${name}`, { organization: name }]))
    const folders = names.map((name) => `Projects/${name}`).reverse()
    const { file } = await cardDesk([{ name: "Projects" }], folders, records)
    expect((await refusal(list(file, { organization: "Acme" }))).details).toEqual({
      reason: "unknown_organization",
      organizations: names.slice(0, 100),
      organizations_total: 101,
    })
  })
})

describe("desk_project_read list in pages", () => {
  test("goes on where the page before stopped, with the totals of all", async () => {
    const { file } = await shopDesk()
    const first = await list(file, { limit: 3 })
    expect([listedPaths(first), first.projects_total, first.ended_total]).toEqual([ACTIVE.slice(0, 3), 4, 1])
    const second = await list(file, { limit: 3, cursor: first.cursor })
    expect([listedPaths(second), second.projects_total, second.cursor]).toEqual([ACTIVE.slice(3), 4, undefined])
  })

  test.each([
    ["another status", { status: "all" }],
    ["an organization", { organization: "Beta Club" }],
  ])("refuses a cursor with %s", async (_what, args) => {
    const { file } = await shopDesk()
    const { cursor } = await list(file, { limit: 1 })
    expect((await refusal(list(file, { ...args, cursor }))).message).toBe(
      "This cursor does not continue this read. Start again without it.",
    )
  })
})
