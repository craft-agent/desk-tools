import { afterEach, describe, expect, test } from "bun:test"
import { removeTemporaryFolders } from "../layout/load.testing"
import { AUDIENCES, type Audience } from "../layout/audience"
import { DRAFTS, namesIn, put, writesDesk } from "../writes/writes.testing"
import { audienceDesk, DOCS, keep, refusedKeep } from "./promote.testing"

afterEach(removeTemporaryFolders)

const OPEN = { clearance: "restricted" }

const pairs = AUDIENCES.flatMap((from) => AUDIENCES.map((to) => [from, to] as const))

const isWider = (from: Audience, to: Audience) =>
  AUDIENCES.indexOf(to) < AUDIENCES.indexOf(from) || (from === to && (from === "shared" || from === "restricted"))

/** A desk with a draft in the first project of an audience, and the item that moves it to the second of another. */
async function between(from: Audience, to: Audience) {
  const desk = await audienceDesk()
  const source = `Work/one-${from}/drafts/job/a.txt`
  await put(desk.root, source)
  return { ...desk, item: { from: source, to: `Work/two-${to}/docs/a.txt` } }
}

describe("an item that goes from one project into another", () => {
  test.each(pairs)("says the audience from %s to %s where that is wider", async (from, to) => {
    const { file, item } = await between(from, to)
    if (!isWider(from, to)) {
      expect((await keep(file, [item], OPEN)).promoted).toHaveLength(1)
      return
    }
    const error = await refusedKeep(file, [item], OPEN)
    const seen =
      from === to
        ? `others: where it lies and "Work/two-${to}" are both ${to}, each to people of its own`
        : `more: it lies where the audience is ${from}, and that of "Work/two-${to}" is ${to}`
    expect([error.code, error.message, error.details]).toEqual([
      "invalid_argument",
      `"${item.from}" would be seen by ${seen}. Tell the person, and say wider_audience: "${to}".`,
      { reason: "wider_audience", audiences: { from, to } },
    ])
    expect((await keep(file, [{ ...item, wider_audience: to }], OPEN)).promoted).toHaveLength(1)
  })

  test("is refused where it names another audience than the project's", async () => {
    const { file, item } = await between("private", "shared")
    const error = await refusedKeep(file, [{ ...item, wider_audience: "public" }])
    expect(error.message).toContain('say wider_audience: "shared".')
    expect(error.details).toEqual({ reason: "wider_audience", audiences: { from: "private", to: "shared" } })
  })

  test("is refused where it names one that is not the project's and reaches no wider", async () => {
    const { root, file, item } = await between("private", "private")
    const error = await refusedKeep(file, [{ ...item, wider_audience: "public" }])
    expect([error.message, error.details]).toEqual([
      `"${item.from}" says wider_audience: "public", but it lies where the audience is private, and that of "Work/two-private" is private. Leave wider_audience out.`,
      { reason: "wider_audience", audiences: { from: "private", to: "private" } },
    ])
    expect(await namesIn(root, "Work/two-private")).toEqual([])
  })

  test("passes with the project's audience named without need", async () => {
    const { file, item } = await between("public", "private")
    expect((await keep(file, [{ ...item, wider_audience: "private" }])).promoted).toHaveLength(1)
  })

  test("has nobody new within its own project", async () => {
    for (const audience of ["shared", "restricted"]) {
      const { root, file } = await audienceDesk()
      await put(root, `Work/one-${audience}/drafts/job/a.txt`)
      const item = { from: `Work/one-${audience}/drafts/job/a.txt`, to: `Work/one-${audience}/docs/a.txt` }
      expect((await keep(file, [item], OPEN)).promoted).toHaveLength(1)
    }
  })

  test.each([
    ["private", "shared", true],
    ["private", "private", false],
    ["shared", "shared", true],
    ["shared", "private", false],
    ["restricted", "private", true],
  ] as const)("from the drafts at the root, which are %s, into a %s project", async (from, to, wider) => {
    const { root, file } = await audienceDesk(from)
    await put(root, "drafts/job/a.txt")
    const call = keep(file, [{ from: "drafts/job/a.txt", to: `Work/one-${to}/docs/a.txt` }], OPEN)
    if (!wider) expect((await call).promoted).toHaveLength(1)
    else await expect(call).rejects.toMatchObject({ details: { audiences: { from, to } } })
  })

  test("shows each old audience of the call once, in the order of the table", async () => {
    const { root, file } = await audienceDesk()
    const sources = ["one-private", "one-shared", "two-private"]
    const items = sources.map((name) => ({
      from: `Work/${name}/drafts/job/${name}`,
      to: `Work/one-public/docs/${name}`,
      wider_audience: "public",
    }))
    for (const { from } of items) await put(root, from)
    let asked = ""
    const confirm = async (request: { message: string }) => {
      asked = request.message
      return true
    }
    await keep(file, items, {}, { confirm })
    expect(asked).toContain("\nWider audience: shared, private → public\n")
  })

  test("is refused together with every other one that is", async () => {
    const { root, file } = await audienceDesk()
    const items = ["a", "b"].map((name) => ({
      from: `Work/one-private/drafts/job/${name}`,
      to: `Work/one-shared/docs/${name}`,
    }))
    for (const { from } of items) await put(root, from)
    const { details } = await refusedKeep(file, items)
    expect((details as any).refused.map(({ path, reason }: any) => [path, reason])).toEqual(
      items.map(({ from }) => [from, "wider_audience"]),
    )
  })
})

describe("one call", () => {
  test("goes into one project", async () => {
    const { root, file } = await writesDesk()
    const names = ["a", "b", "c", "d"]
    for (const name of names) await put(root, `${DRAFTS}/job/${name}`)
    const projects = ["Projects/Acme", "Home/Birch", "projects/ACME", "Projects/Ledger"]
    const items = names.map((name, index) => ({ from: `${DRAFTS}/job/${name}`, to: `${projects[index]}/docs/${name}` }))

    const two = await refusedKeep(file, items.slice(0, 3))
    expect([two.code, two.message, two.details]).toEqual([
      "invalid_argument",
      'One call goes into one project, and these go into "Projects/Acme" and "Home/Birch". Make one call for each.',
      { reason: "several_destinations", destinations: ["Projects/Acme", "Home/Birch"] },
    ])
    const three = await refusedKeep(file, items)
    expect(three.message).toContain('"Projects/Acme", "Home/Birch" and "Projects/Ledger"')
    expect(await namesIn(root, DOCS)).toEqual([])
  })
})
