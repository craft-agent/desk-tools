import { afterEach, describe, expect, test } from "bun:test"
import { removeTemporaryFolders } from "../layout/load.testing"
import type { ToolOptions } from "../tool"
import { cardDesk } from "./known.testing"
import { view } from "./read.testing"

afterEach(removeTemporaryFolders)

const OWNER = "github.com/acme"
const SHOP = `${OWNER}/shop`

type Records = Record<string, string[] | null>

/** The view of `Acme` on a desk whose projects name these repositories; `null` is a record that is broken. */
async function viewOf(records: Records, entries: object[] = [], options: ToolOptions = {}) {
  const cards = Object.entries(records).map(([name, repositories]) => [
    `Projects/${name}`,
    repositories === null ? "{" : { repositories },
  ])
  const folders = Object.keys(records).map((name) => `Projects/${name}`)
  const { file } = await cardDesk([{ name: "Projects", projects: entries }], folders, Object.fromEntries(cards))
  return view(file, "Acme", options)
}

const elsewhere = async (...of: Parameters<typeof viewOf>): Promise<string[] | undefined> =>
  (await viewOf(...of)).repositories_elsewhere?.map(
    ({ repository, project }: Record<string, string>) => `${repository} ${project}`,
  )

describe("what other projects have of an owner that a project names", () => {
  test.each<[string, Records, string[]]>([
    ["a repository, by its address alone", { Shop: [`https://jane:s3cret@${SHOP}.git`] }, [`${SHOP} Projects/Shop`]],
    [
      "one that two others name alike",
      { Kit: [SHOP], Shop: [SHOP] },
      [`${SHOP} Projects/Kit`, `${SHOP} Projects/Shop`],
    ],
    [
      "a group, and what a third has of it",
      { Kit: [`${OWNER}/tools`], Shop: [`${OWNER}/tools/web`] },
      [`${OWNER}/tools Projects/Kit`, `${OWNER}/tools/web Projects/Shop`],
    ],
    [
      "all that one names",
      { Shop: [SHOP, "github.com/beta/pier", `${OWNER}/web`] },
      [`${SHOP} Projects/Shop`, `${OWNER}/web Projects/Shop`],
    ],
  ])("is told: %s", async (_, others, rows) => {
    expect(await elsewhere({ Acme: [OWNER], ...others })).toEqual(rows)
  })

  test.each<[string, Records]>([
    ["both name it alike", { Acme: [SHOP], Shop: [SHOP] }],
    ["this one names it beside its owner", { Acme: [OWNER, SHOP], Shop: [SHOP] }],
    ["this one leaves it out", { Acme: [OWNER, `!${SHOP}`], Shop: [SHOP] }],
    ["the other leaves it out", { Acme: [OWNER], Shop: [`!${SHOP}`] }],
    ["the other names it and leaves it out", { Acme: [OWNER], Shop: [SHOP, `!${SHOP}`] }],
    ["the other has the owner of what this one names", { Acme: [SHOP], Shop: [OWNER] }],
    ["the other names one of another owner", { Acme: [OWNER], Shop: ["github.com/beta/shop"] }],
    ["the record of the other is broken", { Acme: [OWNER], Shop: null }],
    ["this one names none", { Acme: [], Shop: [SHOP] }],
    ["the record of this one is broken", { Acme: null, Shop: [SHOP] }],
  ])("is not told where %s", async (_, records) => {
    const result = await viewOf(records)
    expect(result).not.toHaveProperty("repositories_elsewhere")
    expect(result).not.toHaveProperty("repositories_elsewhere_total")
  })

  test("is told of a closed project only to a caller that sees it", async () => {
    const records = { Acme: [OWNER], Merger: [SHOP] }
    const closed = [{ name: "Merger", audience: "restricted" }]
    expect(await elsewhere(records, closed)).toBeUndefined()
    expect(await elsewhere(records, closed, { clearance: "restricted" })).toEqual([`${SHOP} Projects/Merger`])
  })

  test("is given up to 200 rows, and counted whole", async () => {
    const many = (of: string) => Array.from({ length: 100 }, (_, at) => `${OWNER}/${of}-${at}`)
    const result = await viewOf({ Acme: [OWNER], Kit: many("kit"), Pier: many("pier"), Shop: many("shop") })
    expect([result.repositories_elsewhere.length, result.repositories_elsewhere_total]).toEqual([200, 300])
  })
})
