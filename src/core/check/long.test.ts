import { afterEach, describe, expect, test } from "bun:test"
import { deskOf, removeTemporaryFolders } from "../layout/load.testing"
import { READ_LIMITS } from "../items/walk"
import { check, placeOf, writeFiles } from "./check.testing"

const MOST_BYTES = 400_000
const MOST_MS = 1000

afterEach(removeTemporaryFolders)

/** Runs of backticks, each one longer than the one before, so that none closes another. */
function lengthening(): string {
  let text = ""
  for (let length = 1; text.length < MOST_BYTES; length++) text += `${"`".repeat(length)} `
  return text.slice(0, MOST_BYTES)
}

/** Texts that would have a pattern start over at each of their places. */
const LONG: readonly (readonly [string, () => string])[] = [
  ["comments that open", () => "<!--".repeat(100_000)],
  ["brackets between line separators", () => "[\u2028".repeat(MOST_BYTES / 4)],
  ["a link with a long fragment", () => `[a](<${"#".repeat(399_000)}\u2028>)`],
  ["runs of backticks that grow", lengthening],
  ["opening brackets", () => "[".repeat(MOST_BYTES)],
  ["links that open", () => "](".repeat(MOST_BYTES / 2)],
  ["marks piled on a letter", () => `a${"\u0301\u0316".repeat(MOST_BYTES / 4 - 1)}`],
  ["a path of marks piled on a letter", () => `[a](${"%CC%81%CC%96".repeat(MOST_BYTES / 12 - 1)})`],
]

describe("no text blocks the check", () => {
  test.each(LONG)("not %s", async (_name, make) => {
    const text = make()
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(MOST_BYTES)
    const { root, file } = await deskOf([])
    await writeFiles(root, { "AGENTS.md": text })
    const started = performance.now()
    const result = await check(file)
    expect(performance.now() - started).toBeLessThan(MOST_MS)
    expect(result.guides).toHaveLength(1)
  })

  // In a project's guide, in an area where nothing is closed, each name of such a path may be looked at.
  test.each([
    ["a link to a path of many names", `[a](${"a/".repeat(199_990)})`, 1],
    ["a path of many names in code", `\`${"a/".repeat(199_990)}\``, 1],
    ["a link that climbs many times", `[a](${"../".repeat(133_000)})`, 0],
    ["a run of ways up in code", `\`${"../".repeat(133_000)}\``, 0],
  ])("not %s", async (_name, text, findings) => {
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(MOST_BYTES)
    const { root, file } = await deskOf([{ name: "Projects" }], ["Projects/Acme/a"])
    await writeFiles(root, { "Projects/Acme/AGENTS.md": text })
    const started = performance.now()
    const result = await check(file)
    expect(performance.now() - started).toBeLessThan(MOST_MS)
    expect(result.guides).toHaveLength(1)
    expect(placeOf(result, "Projects/Acme")?.guide_findings_total ?? 0).toBe(findings)
  })

  test("says that the time for looks is over, and counts no project it did not reach", async () => {
    const { root, file } = await deskOf([{ name: "Projects" }], ["Projects/Acme"])
    await writeFiles(root, { "Projects/Acme/AGENTS.md": "See `./gone.md`.\n" })
    const limit = READ_LIMITS.ms
    READ_LIMITS.ms = 0
    try {
      const result = await check(file)
      expect(result).toMatchObject({ limit_reached: true, guides: [], projects_total: 1, projects_in_order: 0 })
    } finally {
      READ_LIMITS.ms = limit
    }
    const result = await check(file)
    expect(result).not.toHaveProperty("limit_reached")
    expect(placeOf(result, "Projects/Acme").guide_findings).toHaveLength(1)
  })
})
