import { afterEach, describe, expect, test } from "bun:test"
import { execFileSync, spawnSync } from "node:child_process"
import { chmod, mkdir, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders, temporaryFolder } from "../layout/load.testing"
import { readRecordFile } from "./record"

/** The documented limit of a record. */
const MAX_BYTES = 64 * 1024
const FIFO_TIMEOUT_MS = 5000

/** A letter outside the basic plane, which is two units of a string and one character. */
const WIDE = "𠀋"

const ADDRESS = "https://a.example/"

afterEach(removeTemporaryFolders)

async function written(content: unknown): Promise<string> {
  const file = join(await temporaryFolder(), "Acme.json")
  const asItIs = typeof content === "string" || Buffer.isBuffer(content)
  await writeFile(file, asItIs ? content : JSON.stringify(content))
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
  ])("%s holds at %d and not one past it", async (_, limit, of, where) => {
    expect(await judgedOf({ version: 1, ...of(limit) })).toBe("there")
    expect(await judgedOf({ version: 1, ...of(limit + 1) })).toEqual([`wrong_value ${where}`])
  })

  test("of the file holds at 64 KiB and not one byte more", async () => {
    const text = '{"version": 1}'
    expect(await judgedOf(text.padEnd(MAX_BYTES))).toBe("there")
    expect(await judgedOf(text.padEnd(MAX_BYTES + 1))).toEqual(["too_large"])
  })
})

describe("what a file holds", () => {
  test("may have a byte order mark in front", async () => {
    expect(await judgedOf('\uFEFF{"version": 1}')).toBe("there")
  })

  test.each<[string, string | Buffer, string]>([
    ["that is not UTF-8", Buffer.from([0x7b, 0xff, 0x7d]), "not_text"],
    ["that is no JSON", "{ version: 1 }", "not_json"],
    ["that is empty", "", "not_json"],
  ])("and %s is told", async (_, content, kind) => {
    expect(await judgedOf(content)).toEqual([kind])
  })

  const DEEP = 30_000
  test.each([
    ["nested deeply", `{"version": 1, "x": ${"[".repeat(DEEP)}${"]".repeat(DEEP)}}`],
    ["a deep list for a name", `{"version": 1, "names": [${"[".repeat(DEEP)}${"]".repeat(DEEP)}]}`],
    ["a list of very many", `{"version": 1, "names": [${"1,".repeat(30_000)}1]}`],
    ["a key given twice very deep", `${"[".repeat(16_000)}${'{"a":1,"a":1},'.repeat(2000)}1${"]".repeat(16_000)}`],
    ["a lone surrogate", '{"version": 1, "names": ["\\ud800"], "\\ud800": 1}'],
  ])("never stops the call: %s", async (_, text) => {
    expect((await readRecordFile(await written(text))).state).toMatch(/^(there|broken)$/)
  })
})

describe("a record that is not a file to read", () => {
  test("is missing where nothing is", async () => {
    expect(await judged(join(await temporaryFolder(), "none.json"))).toBe("missing")
  })

  test.each([
    ["a link to a record", async (at: string) => symlink(await written({ version: 1 }), at)],
    ["a link to nothing", async (at: string) => symlink("nowhere", at)],
    ["a folder", (at: string) => mkdir(at)],
  ])("is unreadable as %s", async (_, make) => {
    const at = join(await temporaryFolder(), "Acme.json")
    await make(at)
    expect(await judged(at)).toEqual(["unreadable"])
  })

  test.skipIf(spawnSync("sh", ["-c", "command -v mkfifo"]).status !== 0)(
    "is unreadable as a FIFO, without waiting for a writer",
    async () => {
      const at = join(await temporaryFolder(), "Acme.json")
      execFileSync("mkfifo", [at])
      expect(await judged(at)).toEqual(["unreadable"])
    },
    FIFO_TIMEOUT_MS,
  )

  test.skipIf(process.getuid?.() === 0)("is unreadable without permission", async () => {
    const at = await written({ version: 1 })
    await chmod(at, 0o000)
    expect(await readRecordFile(at)).toEqual({
      state: "broken",
      problems: [{ kind: "unreadable", where: "", detail: "There is no permission to read it." }],
    })
  })

  test("throws for a cancellation alone", async () => {
    const at = await written({ version: 1 })
    await expect(readRecordFile(at, AbortSignal.abort("stop"))).rejects.toMatchObject({ name: "AbortError" })
  })
})
