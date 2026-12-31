import { afterEach, describe, expect, test } from "bun:test"
import { removeTemporaryFolders } from "../layout/load.testing"
import { describeCall, edit, editDesk, recordText, refused, SHOP as SHOP_PAGE } from "./edit.testing"
import { cardDesk } from "./known.testing"
import { list, listedPaths } from "./read.testing"
import { snapshot } from "./tree.testing"

afterEach(removeTemporaryFolders)

const SHOP = "github.com/acme/shop"

const OLD_SITE = "!github.com/acme/old-site"

/** An entry as a person wrote it, with a password. */
const WITH_PASSWORD = "https://jane:hunter2@GitHub.com/Acme/Shop.git"

const GARDEN = "git@git.example:themes/garden.git"

const SECRETS = /jane|hunter2/

/** The record of `Acme` with entries as a person wrote them, among keys of their own. */
const HAND = [
  "{",
  '\t"my note":   "keep me",',
  '  "version": 1,',
  `  "repositories": ["${WITH_PASSWORD}", "${GARDEN}",`,
  `     "${OLD_SITE}"],`,
  '  "zzz": [ ]',
  "}",
].join("\r\n")

const written = (repositories: string[]) =>
  `${JSON.stringify({ "my note": "keep me", version: 1, repositories, zzz: [] }, null, 2)}\n`

const change = (file: string, args: Record<string, unknown>) => edit(file, { project: "Acme", ...args })

type Case = [string, Record<string, unknown>, string[]]

const CASES: Case[] = [
  [
    "new ones come behind, by address and mark",
    { add_repositories: ["ssh://git@GitHub.com:22/Acme/Web.git/", "!https://jane:hunter2@github.com/acme/kit"] },
    [WITH_PASSWORD, GARDEN, OLD_SITE, "github.com/Acme/Web", "!github.com/acme/kit"],
  ],
  ["one goes by its address in any spelling", { remove_repositories: ["GitHub.com/ACME/shop"] }, [GARDEN, OLD_SITE]],
  [
    "one that is left out goes by its mark",
    { remove_repositories: ["!git@github.com:acme/old-site.git"] },
    [WITH_PASSWORD, GARDEN],
  ],
  [
    "one goes and one comes",
    { remove_repositories: [GARDEN], add_repositories: ["github.com/acme"] },
    [WITH_PASSWORD, OLD_SITE, "github.com/acme"],
  ],
  [
    "one changes its mark",
    { remove_repositories: [OLD_SITE], add_repositories: ["github.com/acme/old-site"] },
    [WITH_PASSWORD, GARDEN, "github.com/acme/old-site"],
  ],
]

describe("the repositories of a record that is changed", () => {
  test.each(CASES)("%s", async (_, args, repositories) => {
    const { root, file } = await editDesk(HAND)
    const description = await describeCall(file, { project: "Acme", ...args })
    const result = await change(file, args)
    expect(result.changed).toEqual(["repositories"])
    expect(await recordText(root)).toBe(written(repositories))
    expect(JSON.stringify([result, description])).not.toMatch(SECRETS)
  })

  test("go with their key where none is left", async () => {
    const { root, file } = await editDesk(HAND)
    await change(file, { remove_repositories: [SHOP, "git.example/themes/garden", OLD_SITE] })
    expect(await recordText(root)).toBe('{\n  "my note": "keep me",\n  "version": 1,\n  "zzz": []\n}\n')
  })

  test("go every time that one is written", async () => {
    const { root, file } = await editDesk({ version: 1, repositories: [WITH_PASSWORD, GARDEN, SHOP] })
    await change(file, { remove_repositories: [SHOP] })
    expect(JSON.parse(await recordText(root)).repositories).toEqual([GARDEN])
  })

  test("stay as the file has them where another field changes", async () => {
    const { root, file } = await editDesk(HAND)
    const result = await change(file, { status: "ended" })
    expect(JSON.parse(await recordText(root)).repositories).toEqual([WITH_PASSWORD, GARDEN, OLD_SITE])
    expect(JSON.stringify(result)).not.toMatch(SECRETS)
  })

  test("show in the prompt those that go and those that come", async () => {
    const { file } = await editDesk(HAND)
    const args = { project: "Acme", remove_repositories: [SHOP], add_repositories: ["GITHUB.com/acme/Web/"] }
    const { text } = await describeCall(file, args)
    expect(text?.body).toBe('repositories\n- "github.com/Acme/Shop"\n+ "github.com/acme/Web"')
  })

  test("stand behind the links, in the record and among what changed", async () => {
    const { root, file } = await editDesk({ version: 1, links: [], zzz: 1 })
    const result = await change(file, { add_repositories: [SHOP], add_links: [{ url: SHOP_PAGE }] })
    expect(result.changed).toEqual(["links", "repositories"])
    expect(Object.keys(JSON.parse(await recordText(root)))).toEqual(["version", "links", "repositories", "zzz"])
  })

  test("are found by a list right after", async () => {
    const { file } = await editDesk({ version: 1 })
    await change(file, { add_repositories: ["git@github.com:Acme/Shop.git"] })
    expect(listedPaths(await list(file, { repository: SHOP }))).toEqual(["Projects/Acme"])
    await change(file, { remove_repositories: [SHOP] })
    expect(listedPaths(await list(file, { repository: SHOP }))).toEqual([])
  })

  test("take one that is left out beside its owner, and give it up again", async () => {
    const { file } = await editDesk({ version: 1, repositories: ["github.com/acme"] })
    await change(file, { add_repositories: [`!${SHOP}`] })
    expect(listedPaths(await list(file, { repository: SHOP }))).toEqual([])
    await change(file, { remove_repositories: [`!${SHOP}`] })
    expect(listedPaths(await list(file, { repository: SHOP }))).toEqual(["Projects/Acme"])
  })

  test("count the two marks of one address apart, where a person wrote both", async () => {
    const { root, file } = await editDesk({ version: 1, repositories: [SHOP, `!${SHOP}`] })
    await change(file, { remove_repositories: [`!${SHOP}`] })
    expect(JSON.parse(await recordText(root)).repositories).toEqual([SHOP])
  })
})

/** The refusal of a call on `Acme`, which leaves the desk as it was and quotes no password. */
async function toldOf(args: Record<string, unknown>, record: object | string = HAND) {
  const { root, file } = await editDesk(record)
  const before = await snapshot(root)
  const told = await refused(file, { project: "Acme", ...args })
  expect(await snapshot(root)).toEqual(before)
  expect(JSON.stringify(told)).not.toMatch(SECRETS)
  return told
}

const NO_ADDRESS = "jane:hunter2@github.com:acme/shop"

const notThere = (entry: string) =>
  `The record has no repository "${entry}" to take out. Give one in remove_repositories as a view gives it.`

const thereAs = (given: string, held: string) =>
  `"${given}" is there already, as "${held}". Take that one out in the same call.`

const REFUSALS: [Record<string, unknown>, string][] = [
  [{ add_repositories: ["github.com/acme", "https://GitHub.com/ACME.git"] }, '"github.com/ACME" is added twice.'],
  [{ add_repositories: ["github.com/acme/web", "!github.com/acme/web"] }, '"!github.com/acme/web" is added twice.'],
  [{ remove_repositories: [SHOP, WITH_PASSWORD] }, '"github.com/Acme/Shop" is taken out twice.'],
  [
    { add_repositories: [WITH_PASSWORD], remove_repositories: [SHOP] },
    '"github.com/Acme/Shop" is both added and taken out. Leave it out of one of the two.',
  ],
  [{ remove_repositories: ["github.com/acme/web"] }, notThere("github.com/acme/web")],
  [{ remove_repositories: ["github.com/acme/old-site"] }, notThere("github.com/acme/old-site")],
  [{ remove_repositories: [`!${SHOP}`] }, notThere(`!${SHOP}`)],
  [{ add_repositories: [SHOP] }, `"${SHOP}" is there already.`],
  [{ add_repositories: [OLD_SITE] }, `"${OLD_SITE}" is there already.`],
  [{ add_repositories: [`!${SHOP}`] }, thereAs(`!${SHOP}`, "github.com/Acme/Shop")],
  [{ add_repositories: ["github.com/acme/old-site"] }, thereAs("github.com/acme/old-site", OLD_SITE)],
]

describe("a change of repositories that cannot be", () => {
  test.each(REFUSALS)("is refused: %j", async (args, message) => {
    expect(await toldOf(args)).toEqual({ code: "invalid_argument", message, details: undefined })
  })

  test.each(["add_repositories", "remove_repositories"])(
    "is refused where %s holds no address, which is not quoted",
    async (argument) => {
      const where = `${argument}[1]`
      const detail = "It is no address of a repository."
      expect(await toldOf({ [argument]: ["github.com/acme/web", NO_ADDRESS] })).toEqual({
        code: "invalid_argument",
        message: `A record cannot hold what the call gives. ${where}: ${detail}`,
        details: { problems: [{ kind: "wrong_value", where, detail }] },
      })
    },
  )

  test.each([
    ["before an address that is given twice", { add_repositories: [SHOP, SHOP, NO_ADDRESS] }],
    ["before what the call replaces", { summary: "New.", add_repositories: [NO_ADDRESS] }],
    ["before an address that is not there", { remove_repositories: ["github.com/acme/web", NO_ADDRESS] }],
  ])("is told for no address %s", async (_, args) => {
    expect((await toldOf(args)).details).toHaveProperty("problems")
  })

  test.each([
    ["links that are given twice", { remove_links: [SHOP_PAGE, SHOP_PAGE] }, '" is taken out twice.'],
    ["names that are given twice", { add_names: ["a", "a"] }, '"a" is added twice.'],
  ])("is told after %s", async (_, args, message) => {
    const told = await toldOf({ add_repositories: [NO_ADDRESS], ...args })
    expect(told.message).toContain(message)
  })

  test("is told as given twice before what the call replaces", async () => {
    const told = await toldOf({ summary: "New.", add_repositories: [SHOP, SHOP] }, { version: 1, summary: "S." })
    expect(told.message).toBe(`"${SHOP}" is added twice.`)
  })

  test("is told as not there after what it replaces and before what is there already", async () => {
    const args = { remove_repositories: ["github.com/acme/web"], add_repositories: [SHOP] }
    expect((await toldOf(args)).message).toBe(notThere("github.com/acme/web"))
    const replacing = await toldOf({ ...args, organization: "O" }, { version: 1, organization: "A" })
    expect(replacing.details).toMatchObject({ reason: "old_value" })
  })

  test("is told as not there after a link that is not", async () => {
    const args = { remove_links: ["https://acme.example/"], remove_repositories: ["github.com/acme/web"] }
    expect((await toldOf(args)).message).toStartWith("The record has no link")
  })

  test("is told as there already after a name that is", async () => {
    const record = { version: 1, names: ["AGS"], repositories: [SHOP] }
    const told = await toldOf({ add_names: ["ags"], add_repositories: [SHOP] }, record)
    expect(told.message).toStartWith('"ags" is there already')
  })

  test("is refused where the record would hold more than it takes", async () => {
    const repositories = Array.from({ length: 100 }, (_, at) => `${SHOP}-${at}`)
    const told = await toldOf({ add_repositories: [SHOP] }, { version: 1, repositories })
    expect(told.message).toBe(
      "A record cannot hold what the call gives. repositories: It holds more than 100 repositories.",
    )
  })

  test("is refused where nothing would change", async () => {
    const told = await toldOf({ add_repositories: [], remove_repositories: [] })
    expect(told.details).toEqual({ reason: "no_change" })
  })
})

describe("an added repository that another project names", () => {
  const desk = (beta: string[], record: object = { version: 1 }) =>
    cardDesk([{ name: "Projects" }], ["Projects/Acme", "Projects/Beta"], {
      "Projects/Acme": record,
      "Projects/Beta": { names: ["Shed"], repositories: beta },
    })

  const sharedFact = async (file: string, args: Record<string, unknown>) => {
    const { facts } = await describeCall(file, { project: "Acme", ...args })
    return facts.find((fact) => fact.label === "Shared with")?.value
  }

  test("is told, and no result says more for it", async () => {
    const { file } = await desk([WITH_PASSWORD])
    expect(await sharedFact(file, { add_repositories: [SHOP] })).toBe("Projects/Beta")
    const result = await change(file, { add_repositories: [SHOP] })
    expect(Object.keys(result).sort()).toEqual(["changed", "project", "replaced", "restore_to", "root"])
    expect(listedPaths(await list(file, { repository: SHOP }))).toEqual(["Projects/Acme", "Projects/Beta"])
  })

  test("is told once on the line of the shared names", async () => {
    const { file } = await desk([SHOP])
    const args = { add_names: ["Shed"], shared_name: true, add_repositories: [SHOP] }
    expect(await sharedFact(file, args)).toBe("Projects/Beta")
  })

  test.each([
    ["names its owner", ["github.com/acme"], { add_repositories: [SHOP] }],
    ["leaves it out", [`!${SHOP}`], { add_repositories: [SHOP] }],
    ["names what the call leaves out", [SHOP], { add_repositories: [`!${SHOP}`] }],
    ["names what the call takes out", [SHOP], { remove_repositories: [SHOP] }],
  ])("is not told where the other %s", async (_, beta, args) => {
    const record = "remove_repositories" in args ? { repositories: [SHOP] } : {}
    const { file } = await desk(beta, record)
    expect(await sharedFact(file, args)).toBeUndefined()
  })

  test("changes nothing where the other project is closed to the caller", async () => {
    const answers = []
    for (const there of [true, false]) {
      const entries = there ? [{ name: "Merger", audience: "restricted" }] : []
      const { file } = await cardDesk(
        [{ name: "Projects", projects: entries }],
        ["Projects/Acme", ...(there ? ["Projects/Merger"] : [])],
        { "Projects/Acme": {}, ...(there && { "Projects/Merger": { repositories: [SHOP] } }) },
      )
      const args = { project: "Acme", add_repositories: [SHOP] }
      const { pins: _pins, ...described } = await describeCall(file, args)
      const { root: _root, replaced: _replaced, ...result } = await edit(file, args)
      answers.push(JSON.stringify([described, result]))
    }
    expect(answers[0]).toBe(answers[1]!)
    expect(answers[0]).not.toContain("Shared with")
  })
})
