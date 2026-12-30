import { afterEach, describe, expect, test } from "bun:test"
import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders } from "../core/layout/load.testing"
import { asMessage, promptUnits } from "../core/writes/prompt"
import { discardCalls, discardPrompts, discardTool, HOSTILE, LANGUAGES, promptsDesk } from "./discard-prompts.testing"
import { nativeTool } from "./native.testing"
import { promotionDesk } from "./promotion-prompts.testing"
import { PACKAGE_TOOLS } from "./tools"
import { visible } from "./visible"

/** What the tests of the Hermes plugin draw on each surface; it has to be what the tool gives now. */
const FIXTURE = join(import.meta.dir, "../hermes/tests/discard_prompts.json")

/** Past the last code point there is. */
const CODE_POINTS_END = 0x110000

afterEach(removeTemporaryFolders)

describe("the count that a prompt is held against", () => {
  test.each(LANGUAGES)("is no less than what a native prompt takes, in %s", async (language) => {
    const { file } = await promptsDesk()
    const calls = (await discardCalls(file)).filter((call) => call.language === language)
    // The call of one item first: it leaves the other one of several where it was.
    for (const { args, units } of calls) {
      const desk = await promptsDesk()
      const { asked, run } = await nativeTool(discardTool.id, { layout_file: desk.file, language })
      await run(args)
      expect(String(asked[0]!.metadata!.message).length).toBeLessThanOrEqual(units)
    }
    expect(calls).toHaveLength(2)
  })

  test.each(LANGUAGES)("is no less than what a promotion with every fact takes, in %s", async (language) => {
    const promote = PACKAGE_TOOLS.find((tool) => tool.id === "desk_draft_promote")!
    for (const only of [1, 2]) {
      // A new name holds no control character; the one of the item still does.
      const { file, items } = await promotionDesk(HOSTILE, HOSTILE.replace(/\p{Cc}/gu, ""))
      const args = { items: items.slice(0, only) }
      const units = promptUnits(await promote.describe!(args, { cwd: "/", options: { layout_file: file } }))
      const { asked, run } = await nativeTool(promote.id, { layout_file: file, language })
      await run(args)
      expect(String(asked[0]!.metadata!.message).length).toBeLessThanOrEqual(units)
    }
  })

  test("stands with real prompts for the tests of the Hermes plugin", async () => {
    const { file } = await promptsDesk()
    expect(await discardPrompts(file)).toEqual(JSON.parse(await readFile(FIXTURE, "utf8")))
  })
})

test("what a discard marks is just what a native prompt marks, so that the prompt adds no mark of its own", () => {
  // Apart from each other, so that no two halves of a pair come together.
  const all = Array.from({ length: CODE_POINTS_END }, (_, point) => String.fromCodePoint(point)).join(" ")
  const message = asMessage({ facts: [{ label: "Name", value: all }] })
  expect(message === `Name: ${visible(all)}\n\n`).toBe(true)
})
