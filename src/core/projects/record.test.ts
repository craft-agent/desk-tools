import { afterEach, describe, expect, test } from "bun:test"
import { writeFile } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders, temporaryFolder } from "../layout/load.testing"
import { readRecordFile } from "./record"

afterEach(removeTemporaryFolders)

async function reading(content: unknown) {
  const file = join(await temporaryFolder(), "Acme.json")
  const asItIs = typeof content === "string" || Buffer.isBuffer(content)
  await writeFile(file, asItIs ? content : JSON.stringify(content))
  return readRecordFile(file)
}

/** The kind and place of each problem of a record of these keys. */
async function problemsOf(content: unknown): Promise<string[]> {
  const read = await reading(content)
  if (read.state !== "broken") throw new Error(`Expected a broken record, got ${read.state}`)
  return read.problems.map(({ kind, where }) => `${kind} ${where}`.trim())
}

const EMPTY = { names: [], status: "active" as const, links: [], repositories: [], otherKeys: [] }

const URL_ = "https://acme.example/"

describe("a value that a key takes", () => {
  test.each<[string, Record<string, unknown>, Record<string, unknown>]>([
    ["nothing but the version", {}, {}],
    ["$schema, which is passed over", { $schema: "record.schema.json" }, {}],
    ["no names", { names: [] }, {}],
    ["names as given", { names: ["AGS", "Acme/Garden", "ＡＧＳ", "Acme  Shop"] }, {}],
    ["a summary", { summary: "What it is." }, {}],
    ["an ended project", { status: "ended" }, {}],
    ["an active project", { status: "active" }, {}],
    ["an organization", { organization: "Acme Holdings" }, {}],
    ["a link without a title", { links: [{ url: URL_ }] }, {}],
    ["a link with a title", { links: [{ title: "The shop", url: URL_ }] }, {}],
    ["an http address", { links: [{ url: "http://acme.example/a?b=c#d" }] }, {}],
    ["a scheme in capitals", { links: [{ url: "HTTPS://acme.example/" }] }, {}],
  ])("is %s", async (_, given, changes) => {
    const { $schema, ...shown } = given
    expect(await reading({ version: 1, ...given })).toEqual({
      state: "there",
      record: { ...EMPTY, ...shown, ...changes },
    } as never)
  })
})

const AT_SPACE = "a space at either end"

describe("a value that a key does not take", () => {
  test.each<[string, Record<string, unknown>, string]>([
    ["$schema that is no text", { $schema: 1 }, "$schema"],
    ["names that are no list", { names: "AGS" }, "names"],
    ["a name that is no text", { names: ["AGS", 1] }, "names[1]"],
    ["an empty name", { names: [""] }, "names[0]"],
    [`a name with ${AT_SPACE}`, { names: ["AGS "] }, "names[0]"],
    ["a name with a wide space in front", { names: ["　AGS"] }, "names[0]"],
    ["a name with a tab", { names: ["A\tGS"] }, "names[0]"],
    ["a name with a line separator", { names: ["A\u2028GS"] }, "names[0]"],
    ["a summary that is no text", { summary: null }, "summary"],
    ["a summary with a line break", { summary: "One.\nTwo." }, "summary"],
    [`a summary with ${AT_SPACE}`, { summary: " One." }, "summary"],
    ["another status", { status: "paused" }, "status"],
    ["a status that is no text", { status: true }, "status"],
    ["an organization that is a list", { organization: ["Acme"] }, "organization"],
    ["an organization with a bell", { organization: "Acme\u0007" }, "organization"],
    ["links that are no list", { links: { url: URL_ } }, "links"],
    ["a link that is text", { links: [URL_] }, "links[0]"],
    ["a link without an address", { links: [{ title: "The shop" }] }, "links[0].url"],
    ["an address that is no text", { links: [{ url: 1 }] }, "links[0].url"],
    ["a path for an address", { links: [{ url: "/shop" }] }, "links[0].url"],
    ["a host alone", { links: [{ url: "acme.example" }] }, "links[0].url"],
    ["another scheme", { links: [{ url: "ftp://acme.example/" }] }, "links[0].url"],
    ["a script", { links: [{ url: "javascript:alert(1)" }] }, "links[0].url"],
    ["an address with a space", { links: [{ url: "https://acme.example/a b" }] }, "links[0].url"],
    ["an address with a wide space", { links: [{ url: "https://acme.example/　" }] }, "links[0].url"],
    ["an address with a line break", { links: [{ url: "https://acme.example/\n" }] }, "links[0].url"],
    ["an empty title", { links: [{ url: URL_, title: "" }] }, "links[0].title"],
    ["a title that is no text", { links: [{ url: URL_, title: 2 }] }, "links[0].title"],
    ["repositories that are no list", { repositories: "github.com/acme" }, "repositories"],
    ["a repository that is no text", { repositories: [1] }, "repositories[0]"],
    ["a host alone for a repository", { repositories: ["github.com/acme", "github.com"] }, "repositories[1]"],
    ["a path on a disk for a repository", { repositories: ["/srv/git/shop.git"] }, "repositories[0]"],
    ["a mark alone", { repositories: ["!"] }, "repositories[0]"],
    ["a mark given twice", { repositories: ["!!github.com/acme"] }, "repositories[0]"],
    ["a mark with a space behind it", { repositories: ["! github.com/acme"] }, "repositories[0]"],
  ])("is %s", async (_, given, where) => {
    expect(await problemsOf({ version: 1, ...given })).toEqual([`wrong_value ${where}`])
  })

  test("is told of a repository without quoting it, since it can hold a password", async () => {
    const read = await reading({ version: 1, repositories: ["jane:s3cret@github.com:acme/shop"] })
    expect(read).toEqual({
      state: "broken",
      problems: [{ kind: "wrong_value", where: "repositories[0]", detail: "It is no address of a repository." }],
    })
  })

  test("is told in one sentence for a person", async () => {
    const read = await reading({ version: 1, names: ["AGS "], status: "paused" })
    expect(read).toEqual({
      state: "broken",
      problems: [
        { kind: "wrong_value", where: "names[0]", detail: "It has a space at either end." },
        { kind: "wrong_value", where: "status", detail: 'Invalid option: expected one of "active"|"ended".' },
      ],
    })
  })
})

describe("the version", () => {
  test("that is another one is judged no further", async () => {
    expect(await problemsOf({ version: 2, names: 3 })).toEqual(["unknown_version version"])
  })

  test.each<[string, unknown]>([
    ["is missing", { names: [] }],
    ["is text", { version: "1" }],
    ["is nothing", { version: null }],
  ])("that %s is a wrong value", async (_, content) => {
    expect(await problemsOf(content)).toEqual(["wrong_value version"])
  })
})

describe("a key that the format does not know", () => {
  test("breaks nothing and is named by its place", async () => {
    const content = { version: 1, kind: "shop", links: [{ url: URL_ }, { url: URL_, label: "x" }], tags: [] }
    expect(await reading(content)).toEqual({
      state: "there",
      record: { ...EMPTY, links: [{ url: URL_ }, { url: URL_ }], otherKeys: ["kind", "tags", "links[1].label"] },
    })
  })

  test("is named also where it is one that every object has", async () => {
    const read = await reading('{"version": 1, "__proto__": {"a": 1}, "constructor": 2}')
    expect(read).toMatchObject({ record: { otherKeys: ["__proto__", "constructor"] } })
  })
})

describe("the problems of one record", () => {
  test("are those of the text first and then those of the shape", async () => {
    const text = '{"version": 1, "status": 1, "summary": "a", "summary": "b", "links": [{"url": "x", "url": "y"}]}'
    expect(await problemsOf(text)).toEqual([
      "same_key summary",
      "same_key links[0].url",
      "wrong_value status",
      "wrong_value links[0].url",
    ])
  })

  test("are at most ten", async () => {
    const names = Array.from({ length: 20 }, () => 1)
    expect(await problemsOf({ version: 1, names })).toHaveLength(10)
    const keys = Array.from({ length: 20 }, (_, at) => `"k${at}": 1, "k${at}": 2`).join(", ")
    expect(await problemsOf(`{"version": 1, "status": 1, ${keys}}`)).toHaveLength(10)
  })

  test.each([
    ["no object", "[]"],
    ["nothing", "null"],
    ["a number", "1"],
  ])("say of %s that it is wrong as a whole", async (_, text) => {
    expect(await problemsOf(text)).toEqual(["wrong_value"])
  })
})
