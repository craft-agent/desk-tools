import { afterEach, describe, expect, test } from "bun:test"
import { removeTemporaryFolders } from "../layout/load.testing"
import { edit, editDesk, recordText, SHOP, STATUS_PAGE } from "./edit.testing"

afterEach(removeTemporaryFolders)

const block = (key: string, value: unknown) => `"${key}": ${JSON.stringify(value, null, 2).replaceAll("\n", "\n  ")}`

const OLD = { summary: "The shop of Acme.", organization: "Acme Holdings" }

const MAIN_LINK = { label: "main", url: SHOP, title: "The shop" }

/** The keys of the hand-written record in its order; `year` stands for "2024", which an object here would move. */
const HELD = {
  note: block("my note", "keep me"),
  version: block("version", 1),
  names: block("names", ["Acme Garden Shop", "AGS"]),
  year: '"2024": {\n    "turnover": 12345678901234567890,\n    "rate": 1.50\n  }',
  summary: block("summary", OLD.summary),
  status: "",
  organization: block("organization", OLD.organization),
  links: block("links", [MAIN_LINK, { url: STATUS_PAGE }]),
  zzz: block("zzz", []),
}

/** The file that the hand-written record becomes, with these fields in place of those that it has. */
const written = (changes: Partial<Record<keyof typeof HELD, string>>) =>
  `{\n  ${Object.values({ ...HELD, ...changes })
    .filter(Boolean)
    .join(",\n  ")}\n}\n`

const names = (...given: string[]) => ({ names: block("names", given) })

const DOCS = { url: "https://docs.acme.example/", title: "Docs" }

type Case = [string, Record<string, unknown>, string[], Partial<Record<keyof typeof HELD, string>>]

const CASES: Case[] = [
  ["a new main name", { main_name: "Acme" }, ["names"], names("Acme", "Acme Garden Shop", "AGS")],
  ["a main name that is there", { main_name: "AGS" }, ["names"], names("AGS", "Acme Garden Shop")],
  ["further names", { add_names: ["Tools", "Yard"] }, ["names"], names("Acme Garden Shop", "AGS", "Tools", "Yard")],
  ["a name to take out", { remove_names: ["ags"] }, ["names"], names("Acme Garden Shop")],
  ["another spelling", { remove_names: ["AGS"], add_names: ["ags"] }, ["names"], names("Acme Garden Shop", "ags")],
  ["another main spelling", { remove_names: ["AGS"], main_name: "ags" }, ["names"], names("ags", "Acme Garden Shop")],
  ["every name to take out", { remove_names: ["AGS", "Acme Garden Shop"] }, ["names"], { names: "" }],
  ["a summary", { summary: "New.", old_summary: OLD.summary }, ["summary"], { summary: block("summary", "New.") }],
  [
    "an organization",
    { organization: "Beta Club", old_organization: OLD.organization },
    ["organization"],
    { organization: block("organization", "Beta Club") },
  ],
  ["a status", { status: "ended" }, ["status"], { status: block("status", "ended") }],
  ["a link", { add_links: [DOCS] }, ["links"], { links: block("links", [MAIN_LINK, { url: STATUS_PAGE }, DOCS]) }],
  ["a link to take out", { remove_links: [STATUS_PAGE] }, ["links"], { links: block("links", [MAIN_LINK]) }],
  ["every link to take out", { remove_links: [STATUS_PAGE, SHOP] }, ["links"], { links: "" }],
  [
    "another title of a link",
    { remove_links: [SHOP], add_links: [{ url: SHOP, title: "Shop" }] },
    ["links"],
    { links: block("links", [{ ...MAIN_LINK, title: "Shop" }, { url: STATUS_PAGE }]) },
  ],
  [
    "a title for a link without one",
    { remove_links: [STATUS_PAGE], add_links: [{ url: STATUS_PAGE, title: "Status" }] },
    ["links"],
    { links: block("links", [MAIN_LINK, { url: STATUS_PAGE, title: "Status" }]) },
  ],
  [
    "no title for a link with one",
    { remove_links: [SHOP], add_links: [{ url: SHOP }] },
    ["links"],
    { links: block("links", [{ label: "main", url: SHOP }, { url: STATUS_PAGE }]) },
  ],
  ["a summary to clear", { clear: ["summary"], old_summary: OLD.summary }, ["summary"], { summary: "" }],
  [
    "an organization to clear",
    { clear: ["organization"], old_organization: OLD.organization },
    ["organization"],
    { organization: "" },
  ],
  [
    "everything at once",
    {
      main_name: "Acme",
      add_names: ["Yard"],
      remove_names: ["AGS"],
      clear: ["summary"],
      old_summary: OLD.summary,
      organization: "Beta Club",
      old_organization: OLD.organization,
      status: "ended",
      add_links: [DOCS],
      remove_links: [STATUS_PAGE],
    },
    ["names", "summary", "status", "organization", "links"],
    {
      // The summary has gone by then, so the status stands behind the names.
      names: `${block("names", ["Acme", "Acme Garden Shop", "Yard"])},\n  ${block("status", "ended")}`,
      summary: "",
      organization: block("organization", "Beta Club"),
      links: block("links", [MAIN_LINK, DOCS]),
    },
  ],
]

describe("a change of the record", () => {
  test.each(CASES)("of %s leaves every other key where it is", async (_, args, changed, expected) => {
    const { root, file } = await editDesk()
    const result = await edit(file, { project: "Acme", ...args })
    expect(await recordText(root)).toBe(written(expected))
    expect(result.changed).toEqual(changed)
  })
})

describe("a name or a link that the record has more than once", () => {
  test.each([
    ["AGS", ["ags", "Yard"]],
    ["ags", ["AGS", "Yard"]],
    ["Ags", ["Yard"]],
  ])("loses the name spelled so, else all that it means: %s", async (given, left) => {
    const { root, file } = await editDesk({ names: ["AGS", "ags", "Yard"] })
    await edit(file, { project: "Acme", remove_names: [given] })
    expect(JSON.parse(await recordText(root)).names).toEqual(left)
  })

  test("keeps one link of an address that gets another title", async () => {
    const links = [{ url: SHOP, title: "One" }, { url: STATUS_PAGE }, { url: SHOP, title: "Two" }]
    const { root, file } = await editDesk({ links })
    await edit(file, { project: "Acme", remove_links: [SHOP], add_links: [{ url: SHOP, title: "New" }] })
    expect(JSON.parse(await recordText(root)).links).toEqual([{ url: SHOP, title: "New" }, { url: STATUS_PAGE }])
  })
})

describe("a field that comes new", () => {
  const ALL = {
    main_name: "AGS",
    summary: "S.",
    status: "ended",
    organization: "Beta Club",
    add_links: [{ url: SHOP }],
  }

  test.each([
    [{ x: 1, version: 1, y: 2 }, ["x", "version", "names", "summary", "status", "organization", "links", "y"]],
    [{ $schema: "s", version: 1 }, ["$schema", "version", "names", "summary", "status", "organization", "links"]],
    [{ organization: "Old", version: 1 }, ["organization", "version", "names", "summary", "status", "links"]],
  ])("stands behind the last one before it on the format's page: %j", async (record, keys) => {
    const { root, file } = await editDesk(JSON.stringify(record))
    const old = "organization" in record ? { old_organization: record.organization } : {}
    await edit(file, { project: "Acme", ...ALL, ...old })
    expect(Object.keys(JSON.parse(await recordText(root)))).toEqual(keys)
  })

  test("keeps the status active only where the record had one", async () => {
    const { root, file } = await editDesk({ status: "ended" })
    await edit(file, { project: "Acme", status: "active" })
    expect(await recordText(root)).toBe('{\n  "version": 1,\n  "status": "active"\n}\n')
  })

  test("leaves an empty list that the call does not change", async () => {
    const { root, file } = await editDesk({ names: [], links: [] })
    await edit(file, { project: "Acme", summary: "S." })
    expect(JSON.parse(await recordText(root))).toEqual({ version: 1, names: [], summary: "S.", links: [] })
  })
})
