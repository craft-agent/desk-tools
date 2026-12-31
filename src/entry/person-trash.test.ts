import { afterEach, describe, expect, test } from "bun:test"
import type { ElicitResult } from "@modelcontextprotocol/sdk/types.js"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { cli, json } from "../cli/testing"
import { matchGrant, measureOf } from "../core/grant/match"
import { removeTemporaryFolders } from "../core/layout/load.testing"
import { putPerson } from "../core/people/read.testing"
import { JANE_CARD, janeDesk, letGo, recordText, recordWith } from "../core/people/version.testing"
import { context } from "../core/projects/calls.testing"
import { call, connect, runCleanups, settings, textOf } from "../mcp/testing"
import { nativeTool } from "./native.testing"
import { PROJECT_PROFILE } from "./profile"
import { PACKAGE_TOOLS } from "./tools"

const DISCARD = "desk_person_discard"
const RESTORE = "desk_person_restore"

afterEach(removeTemporaryFolders)
afterEach(runCleanups)

/** A desk on which a version of Jane lies in the trash, and another Jane has the place by now. */
async function restoreDesk() {
  const desk = await janeDesk()
  const { entry } = await letGo(desk.file, "jane-doe")
  await putPerson(desk.root, "jane-doe.json", recordWith("Jane Smith"))
  const { discarded } = JSON.parse(readFileSync(join(desk.root, entry, "record.json"), "utf8"))
  return { ...desk, args: { entry, replace: true }, discarded: String(discarded) }
}

const native = (tool: string, file: string, options: Record<string, unknown> = {}, onAsked?: () => void) =>
  nativeTool(tool, { layout_file: file, toolsets: ["people"], ...options }, onAsked)

async function asked(tool: string, file: string, args: Record<string, unknown>, language?: string) {
  const { asked, run } = await native(tool, file, { ...(language && { language }) })
  await run(args)
  const [request] = asked
  expect([request!.action, request!.resources, request!.save]).toEqual([tool, ["*"], []])
  return String(request!.metadata!.message)
}

describe("the question before a record is let go", () => {
  test("says whose it is and that there is a way back", async () => {
    const { file } = await janeDesk()
    expect(await asked(DISCARD, file, { person: "Jane Doe" })).toBe(
      [
        'About to let the record of "jane-doe" go',
        "",
        "--- Details ---",
        "",
        "Name: Jane Doe",
        "Way back: restorable until a person empties the trash",
      ].join("\n"),
    )
  })

  test("speaks Japanese", async () => {
    const { file } = await janeDesk()
    expect(await asked(DISCARD, file, { person: "jane-doe" }, "ja")).toBe(
      [
        '"jane-doe" の記録をゴミ箱に移そうとしています',
        "",
        "--- 詳細 ---",
        "",
        "名前: Jane Doe",
        "元に戻す: ゴミ箱を空にするまで戻せます",
      ].join("\n"),
    )
  })
})

describe("the question before a record comes back", () => {
  test("says which version, when it was let go and whose record gives way", async () => {
    const { file, args, discarded } = await restoreDesk()
    expect(await asked(RESTORE, file, args)).toBe(
      [
        'About to bring the record of "jane-doe" back',
        "",
        "--- Details ---",
        "",
        "Name: Jane Doe",
        `Let go: ${discarded}`,
        "Replaces: Jane Smith",
      ].join("\n"),
    )
  })

  test("speaks Japanese", async () => {
    const { file, args, discarded } = await restoreDesk()
    expect(await asked(RESTORE, file, args, "ja")).toBe(
      [
        '"jane-doe" の記録を元に戻そうとしています',
        "",
        "--- 詳細 ---",
        "",
        "名前: Jane Doe",
        `ゴミ箱に移した日時: ${discarded}`,
        "置き換え: Jane Smith",
      ].join("\n"),
    )
  })

  test("names the file where the record that gives way cannot be read", async () => {
    const { root, file, args } = await restoreDesk()
    writeFileSync(join(root, JANE_CARD), "{")
    expect(await asked(RESTORE, file, args)).toContain("Replaces: jane-doe")
  })
})

describe("a native plugin", () => {
  test.each([
    [DISCARD, { person: "nobody" }, "Nobody is recorded"],
    [RESTORE, { entry: "rolodex/.trash/20260101T000000-000001" }, "There is no entry"],
  ])("asks nothing where %s cannot run", async (tool, args, words) => {
    const { file } = await janeDesk()
    const { asked, run } = await native(tool, file)
    await expect(run(args)).rejects.toThrow(words)
    expect(asked).toEqual([])
  })

  test.each([
    [DISCARD, () => ({ person: "jane-doe" })],
    [RESTORE, (args: Record<string, unknown>) => args],
  ])("does not run %s where the record changed after it was asked", async (tool, argsOf) => {
    const { root, file, args } = await restoreDesk()
    const changed = recordWith("Jane Smith", "Jane")
    const change = () => writeFileSync(join(root, JANE_CARD), changed)
    const { run } = await native(tool, file, {}, change)
    await expect(run(argsOf(args))).rejects.toThrow("what its approval showed changed before it could run")
    expect(await recordText(root, "jane-doe")).toBe(changed)
  })
})

describe("an MCP client with its own form", () => {
  const form = { elicitation: { form: {} } }

  async function client(file: string, answer: ElicitResult) {
    const entry = settings({ confirm: "elicitation", toolsets: ["people"], options: { layout_file: file } })
    const capabilities = { capabilities: form, answer }
    return connect(PACKAGE_TOOLS, entry, capabilities, { toolsets: PROJECT_PROFILE.toolsets })
  }

  const accept: ElicitResult = { action: "accept", content: { confirm: true } }

  const resultOf = async (of: ReturnType<typeof call>) => JSON.parse(textOf(await of))

  test("says what the prompt says, and nothing moves where it is declined", async () => {
    const { root, file } = await janeDesk()
    const { client: mcp, elicited } = await client(file, { action: "decline" })
    const result = await call(mcp, DISCARD, { person: "jane-doe" })
    expect([result.isError, JSON.parse(textOf(result)).error.code]).toEqual([true, "declined"])
    expect(elicited).toMatchObject([
      {
        message: [
          'About to let the record of "jane-doe" go',
          "Name: Jane Doe",
          "Way back: restorable until a person empties the trash",
          "",
          "",
        ].join("\n"),
      },
    ])
    expect(existsSync(join(root, JANE_CARD))).toBe(true)
  })

  test("lets go, lists and brings back once accepted, with results that hold their schema", async () => {
    const { root, file } = await janeDesk()
    const { client: mcp, elicited } = await client(file, accept)
    const gone = await resultOf(call(mcp, DISCARD, { person: "jane-doe" }))
    const listed = await resultOf(call(mcp, "desk_person_read", { method: "discarded" }))
    expect(listed.entries).toMatchObject([{ entry: gone.entry, person: "jane-doe", name: "Jane Doe" }])
    expect(listed.to_free_space).toEndWith(" --clearance restricted")
    const back = await resultOf(call(mcp, RESTORE, { entry: gone.entry }))
    expect(back.person.names).toEqual(["Jane Doe"])
    expect(elicited).toHaveLength(2)
    expect(existsSync(join(root, JANE_CARD))).toBe(true)
  })
})

describe("a grant", () => {
  const grantOf = (tool: string, bounds: Record<string, boolean>) => ({
    id: "g1",
    tool,
    targets: ["*"],
    bounds,
    rate: null,
    created_at: "2026-05-31T12:00:00Z",
    expires_at: "2026-06-30T12:00:00Z",
    reason: "setup",
  })

  test.each([
    [{ replace: false }, {}, true],
    [{ replace: false }, { replace: true }, false],
    [{ replace: true }, { replace: true }, true],
  ])("of %j covers a restore with %j: %p", async (bounds, more, covered) => {
    const { file, args } = await restoreDesk()
    const tool = PACKAGE_TOOLS.find(({ id }) => id === RESTORE)!
    const measured = await tool.measure!(tool.input.strict().parse({ entry: args.entry, ...more }), context(file))
    const matched = matchGrant({
      call: { tool: RESTORE, targets: ["*"], measure: measureOf(tool.bounds!, measured) },
      bounds: tool.bounds,
      grants: [grantOf(RESTORE, bounds)],
      now: new Date("2026-06-01T12:00:00Z"),
      used: () => 0,
    })
    expect(matched.covered).toBe(covered)
  })

  test("bounds nothing of a discard beside its targets", () => {
    expect(PACKAGE_TOOLS.find(({ id }) => id === DISCARD)!.bounds).toBeUndefined()
  })
})

test.each([DISCARD, RESTORE])("the command line gives %s no target that could be saved", async (tool) => {
  const { file, args } = await restoreDesk()
  const given = tool === DISCARD ? { person: "jane-doe" } : args
  const run = await cli(["target", tool, "--cwd", "/", "--layout-file", file], JSON.stringify(given), {
    specs: PACKAGE_TOOLS,
    profile: PROJECT_PROFILE,
    env: {},
  })
  expect(json(run).resources).toEqual(["*"])
})
