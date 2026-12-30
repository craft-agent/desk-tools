import { afterEach, describe, expect, test } from "bun:test"
import { writeFile } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders, temporaryFolder } from "../layout/load.testing"
import { readRecordFile } from "./record"

/** A letter outside the basic plane, which is two units of a string and one character. */
const WIDE = "𠀋"

const ADDRESS = "https://a.example/"

afterEach(removeTemporaryFolders)

async function written(content: unknown): Promise<string> {
  const file = join(await temporaryFolder(), "Acme.json")
  await writeFile(file, JSON.stringify(content))
  return file
}

/** `"there"`, or the kind and place of each problem. */
async function judged(file: string): Promise<string | string[]> {
  const read = await readRecordFile(file)
  if (read.state !== "broken") return read.state
  return read.problems.map(({ kind, where }) => `${kind} ${where}`.trim())
}

const judgedOf = async (content: unknown) => judged(await written(content))

describe("a limit", () => {
  test.each<[string, number, (size: number) => Record<string, unknown>, string]>([
    ["of the names", 20, (size) => ({ names: Array(size).fill("a") }), "names"],
    ["of the links", 50, (size) => ({ links: Array(size).fill({ url: ADDRESS }) }), "links"],
    ["of a name", 100, (size) => ({ names: [WIDE.repeat(size)] }), "names[0]"],
    ["of the summary", 500, (size) => ({ summary: WIDE.repeat(size) }), "summary"],
    ["of the organization", 100, (size) => ({ organization: WIDE.repeat(size) }), "organization"],
    ["of a title", 100, (size) => ({ links: [{ url: ADDRESS, title: WIDE.repeat(size) }] }), "links[0].title"],
    [
      "of an address",
      2000,
      (size) => ({ links: [{ url: ADDRESS + WIDE.repeat(size - ADDRESS.length) }] }),
      "links[0].url",
    ],
    ["of the repositories", 100, (size) => ({ repositories: Array(size).fill("github.com/acme") }), "repositories"],
    [
      "of a repository's address",
      300,
      (size) => ({ repositories: [`!a.example/${WIDE.repeat(size - "a.example/".length)}`] }),
      "repositories[0]",
    ],
  ])("%s holds at %d and not one past it", async (_, limit, of, where) => {
    expect(await judgedOf({ version: 1, ...of(limit) })).toBe("there")
    expect(await judgedOf({ version: 1, ...of(limit + 1) })).toEqual([`wrong_value ${where}`])
  })
})
