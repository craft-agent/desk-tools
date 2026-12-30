import { afterEach, describe, expect, test } from "bun:test"
import { removeTemporaryFolders } from "../layout/load.testing"
import { repositoryAddress } from "../repositories/address"
import { cardDesk, known } from "./known.testing"
import { claimOf, projectsWith } from "./repositories"

afterEach(removeTemporaryFolders)

const SHOP = "github.com/acme/shop"

const address = (text: string) => repositoryAddress(text)!

/** Each project of a desk with the entries of its record; `null` is a record that is broken. */
async function claimedBy(records: Record<string, string[] | null>, asked: string): Promise<string[]> {
  const folders = Object.keys(records).map((name) => `Projects/${name}`)
  const cards = Object.fromEntries(
    Object.entries(records).map(([name, repositories]) => {
      return [`Projects/${name}`, repositories === null ? "{" : { repositories }]
    }),
  )
  const { file } = await cardDesk([{ name: "Projects" }], folders, cards)
  const { projects } = await known(file)
  return projectsWith(projects, address(asked)).map(({ name }) => name)
}

async function claim(repositories: string[], asked: string) {
  const { file } = await cardDesk([{ name: "Projects" }], ["Projects/Acme"], { "Projects/Acme": { repositories } })
  const [project] = (await known(file)).projects
  const reading = project!.record!.reading
  return reading.state === "there" ? claimOf(reading.record, address(asked)) : "broken"
}

describe("the claim of a record", () => {
  test.each<[string, string[], string, number | undefined]>([
    ["of the repository itself", [SHOP], SHOP, 3],
    ["of its owner", ["github.com/acme"], SHOP, 2],
    ["by the longest entry", ["github.com/acme", SHOP], SHOP, 3],
    ["by the longest entry, whichever comes first", [SHOP, "github.com/acme"], SHOP, 3],
    ["of another owner", ["github.com/beta"], SHOP, undefined],
    ["of nothing", [], SHOP, undefined],
    ["left out of its owner's", ["github.com/acme", `!${SHOP}`], SHOP, undefined],
    ["left out where both name it alike", [SHOP, `!${SHOP}`], SHOP, undefined],
    ["left out where both name it alike, the other way round", [`!${SHOP}`, SHOP], SHOP, undefined],
    ["of one repository of a group left out", ["!github.com/acme", SHOP], SHOP, 3],
    ["of the others of that group", ["!github.com/acme", SHOP], "github.com/acme/web", undefined],
    ["without regard to case", ["GitHub.com/Acme", "!github.com/ACME/SHOP"], SHOP, undefined],
    ["by an address as git takes it", ["git@github.com:acme/shop.git"], SHOP, 3],
  ])("%s", async (_, repositories, asked, segments) => {
    expect(await claim(repositories, asked)).toBe(segments as number)
  })
})

describe("the projects that a repository belongs to", () => {
  test.each<[string, Record<string, string[] | null>, string[]]>([
    ["the owner of its owner", { Acme: ["github.com/acme"] }, ["Acme"]],
    ["the one that names it alone", { Acme: [SHOP] }, ["Acme"]],
    ["the one with the longer entry", { Acme: ["github.com/acme"], Shop: [SHOP] }, ["Shop"]],
    ["the one with the longer entry, sorted before", { Acme: [SHOP], Shop: ["github.com/acme"] }, ["Acme"]],
    ["both that name it alike", { Acme: [SHOP], Shop: ["GITHUB.com/acme/SHOP"] }, ["Acme", "Shop"]],
    ["both that have its owner", { Acme: ["github.com/acme"], Shop: ["github.com/acme"] }, ["Acme", "Shop"]],
    ["the other where the owner's leaves it out", { Acme: ["github.com/acme", `!${SHOP}`], Shop: [SHOP] }, ["Shop"]],
    ["the owner's where the other leaves it out", { Acme: ["github.com/acme"], Shop: [`!${SHOP}`] }, ["Acme"]],
    ["nobody where the one that has it leaves it out", { Acme: ["github.com/acme", `!${SHOP}`] }, []],
    ["the owner's where a longer record is broken", { Acme: ["github.com/acme"], Shop: null }, ["Acme"]],
    ["nobody", { Acme: ["github.com/beta"], Shop: [] }, []],
  ])("are %s", async (_, records, names) => {
    expect(await claimedBy(records, SHOP)).toEqual(names)
  })
})
