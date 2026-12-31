import { afterEach, describe, expect, test } from "bun:test"
import { removeTemporaryFolders } from "../layout/load.testing"
import { cardText, describeCall, ensure, refused } from "./ensure.testing"
import { cardDesk } from "./known.testing"
import { list, listedPaths } from "./read.testing"
import { snapshot } from "./tree.testing"

afterEach(removeTemporaryFolders)

const SHOP = "github.com/acme/shop"

const ACME = { area: "Projects", name: "Acme" }

/** Each spelling with a user or a password in it, or in another case than it is recorded in. */
const GIVEN = [
  "https://jane:hunter2@GitHub.com/Acme/Shop.git/",
  "git@git.example:themes/garden.git",
  "github.com/acme/",
  "!ssh://jane@github.com:22/acme/old-site",
]

const RECORDED = ["github.com/Acme/Shop", "git.example/themes/garden", "github.com/acme", "!github.com/acme/old-site"]

const SECRETS = /jane|hunter2|git@|ssh:|https:|\.git["/]/

const desk = (records: Record<string, object | string> = {}, folders: string[] = []) =>
  cardDesk([{ name: "Projects" }], ["Projects/Acme", ...folders], records)

describe("the repositories of a new record", () => {
  test("are recorded by their addresses and marks alone", async () => {
    const { root, file } = await desk()
    const args = { ...ACME, repositories: GIVEN }
    const description = await describeCall(file, args)
    const result = await ensure(file, args)
    expect(await cardText(root, "Projects/Acme")).toBe(
      `{\n  "version": 1,\n  "repositories": [\n${RECORDED.map((entry) => `    "${entry}"`).join(",\n")}\n  ]\n}\n`,
    )
    expect(result).toMatchObject({ recorded: true, project: { repositories: RECORDED } })
    expect(JSON.stringify([result, description])).not.toMatch(SECRETS)
  })

  test("stand behind the links, beside every other field", async () => {
    const { root, file } = await desk()
    const fields = {
      names: ["AGS"],
      summary: "S.",
      status: "ended",
      organization: "O",
      links: [{ url: "https://shop.acme.example/" }],
    }
    await ensure(file, { ...ACME, repositories: [SHOP], ...fields })
    const written = { version: 1, ...fields, repositories: [SHOP] }
    expect(await cardText(root, "Projects/Acme")).toBe(`${JSON.stringify(written, null, 2)}\n`)
  })

  test("are found by a list right after", async () => {
    const { file } = await desk()
    await ensure(file, { ...ACME, repositories: ["git@github.com:Acme/Shop.git"] })
    expect(listedPaths(await list(file, { repository: SHOP }))).toEqual(["Projects/Acme"])
  })

  test("keep an empty list as the other lists do", async () => {
    const { root, file } = await desk()
    expect(await ensure(file, { ...ACME, repositories: [] })).toMatchObject({ recorded: true })
    expect(await cardText(root, "Projects/Acme")).toBe('{\n  "version": 1,\n  "repositories": []\n}\n')
  })

  test("are refused where one is no address, which is not quoted", async () => {
    const { root, file } = await desk()
    const before = await snapshot(root)
    const told = await refused(file, {
      ...ACME,
      repositories: [SHOP, "jane:hunter2@github.com:acme/shop", "/srv/git/shop.git"],
    })
    const detail = "It is no address of a repository."
    expect(told).toEqual({
      code: "invalid_argument",
      message: `A record cannot hold what the call gives. repositories[1]: ${detail} repositories[2]: ${detail}`,
      details: {
        problems: [1, 2].map((at) => ({ kind: "wrong_value", where: `repositories[${at}]`, detail })),
      },
    })
    expect(await snapshot(root)).toEqual(before)
  })

  test("are refused for being no address before the record that is there is looked at", async () => {
    const { file } = await desk({ "Projects/Acme": {} })
    expect(await refused(file, { ...ACME, repositories: ["shop"] })).toMatchObject({
      details: { problems: [{ where: "repositories[0]" }] },
    })
  })

  test("are refused where they are more than a record holds", async () => {
    const { file } = await desk()
    const repositories = Array.from({ length: 101 }, (_, at) => `${SHOP}-${at}`)
    expect((await refused(file, { ...ACME, repositories })).message).toBe(
      "A record cannot hold what the call gives. repositories: It holds more than 100 repositories.",
    )
  })

  test("are told in a refusal where the prompt cannot hold them", async () => {
    const { file } = await desk()
    const repositories = Array.from({ length: 100 }, (_, at) => `${SHOP}-${"x".repeat(100)}-${at}`)
    expect(await refused(file, { ...ACME, repositories })).toMatchObject({
      message:
        'The record of "Projects/Acme" is longer than a person can read in the prompt. Give a shorter summary, fewer names, fewer links or fewer repositories.',
      details: { reason: "too_many" },
    })
  })
})

describe("repositories beside a record that is there", () => {
  const HELD = ["https://jane:hunter2@github.com/Acme/Shop.git", "!github.com/acme/old-site"]

  test.each([
    [["!GitHub.com/acme/OLD-SITE", "git@github.com:acme/shop.git", SHOP]],
    [[SHOP, "!github.com/acme/old-site"]],
  ])("say what it says, as a set by address and mark: %j", async (repositories) => {
    const { root, file } = await desk({ "Projects/Acme": { repositories: HELD } })
    const before = await snapshot(root)
    const result = await ensure(file, { ...ACME, repositories })
    expect(result).toMatchObject({ recorded: false, project: { repositories: expect.any(Array) } })
    expect(JSON.stringify(result)).not.toMatch(SECRETS)
    expect(await snapshot(root)).toEqual(before)
  })

  test.each([
    [[SHOP]],
    [[SHOP, "github.com/acme/old-site"]],
    [[SHOP, "!github.com/acme/old-site", "github.com/acme/web"]],
    [[]],
  ])("are refused where they say otherwise: %j", async (repositories) => {
    const { file } = await desk({ "Projects/Acme": { repositories: HELD } })
    expect(await refused(file, { ...ACME, repositories })).toEqual({
      code: "invalid_argument",
      message: '"Projects/Acme" has a record already. Change it with desk_project_edit.',
      details: { reason: "recorded" },
    })
  })

  test("say nothing new where neither has any", async () => {
    const { file } = await desk({ "Projects/Acme": {} })
    expect(await ensure(file, { ...ACME, repositories: [] })).toMatchObject({ recorded: false })
  })
})

describe("a repository that another project names", () => {
  const sharedFact = async (
    file: string,
    repositories: string[],
    args: Record<string, unknown> = {},
  ): Promise<unknown> => {
    const { facts } = await describeCall(file, { ...ACME, repositories, ...args })
    return facts.find((fact) => fact.label === "Shared with")?.value
  }

  const beta = (entries: string[]) => desk({ "Projects/Beta": { repositories: entries } }, ["Projects/Beta"])

  test("is told where it names the same address, however it is spelled", async () => {
    const { file } = await beta(["https://jane:hunter2@github.com/Acme/Shop.git"])
    expect(await sharedFact(file, ["git@github.com:acme/shop.git"])).toBe("Projects/Beta")
    const result = await ensure(file, { ...ACME, repositories: [SHOP] })
    expect(Object.keys(result).sort()).toEqual(["created", "made", "project", "recorded", "root"])
  })

  test.each([
    ["leaves it out", [`!${SHOP}`], SHOP],
    ["names it and leaves it out", [SHOP, `!${SHOP}`], SHOP],
    ["names its owner", ["github.com/acme"], SHOP],
    ["names what lies below", [`${SHOP}/sub`], SHOP],
    ["names it, where the call leaves it out", [SHOP], `!${SHOP}`],
    ["has a broken record", ["no address"], SHOP],
  ])("is not told where the other %s", async (_, held, given) => {
    const { file } = await beta(held)
    expect(await sharedFact(file, [given])).toBeUndefined()
  })

  test("is told on one line with the projects that share a name, each once", async () => {
    const records = {
      "Projects/Beta": { names: ["AGS"], repositories: [SHOP] },
      "Projects/Gamma": { repositories: [SHOP] },
    }
    const { file } = await desk(records, ["Projects/Beta", "Projects/Gamma"])
    const named = { names: ["AGS"], shared_name: true }
    expect(await sharedFact(file, [SHOP], named)).toBe("Projects/Beta, Projects/Gamma")
  })

  test("is not told where no record is written", async () => {
    const records = { "Projects/Acme": { repositories: [SHOP] }, "Projects/Beta": { repositories: [SHOP] } }
    const { file } = await desk(records, ["Projects/Beta"])
    expect(await sharedFact(file, [SHOP])).toBeUndefined()
  })

  test("changes nothing where the other project is closed to the caller", async () => {
    const answers = []
    for (const there of [true, false]) {
      const entries = there ? [{ name: "Merger", audience: "restricted" }] : []
      // A record of another project, so that the folders of records are there on both desks.
      const { root, file } = await cardDesk(
        [{ name: "Projects", projects: entries }],
        ["Projects/Acme", "Projects/Zed", ...(there ? ["Projects/Merger"] : [])],
        { "Projects/Zed": {}, ...(there && { "Projects/Merger": { repositories: [SHOP] } }) },
      )
      const args = { ...ACME, repositories: [SHOP] }
      const { pins: _pins, ...described } = await describeCall(file, args)
      const { root: _root, ...result } = await ensure(file, args)
      answers.push(JSON.stringify([described, result]).replaceAll(root, ""))
    }
    expect(answers[0]).toBe(answers[1]!)
    expect(answers[0]).not.toContain("Shared with")
  })
})
