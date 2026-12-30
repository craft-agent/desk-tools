import { afterEach, describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, readFileSync, renameSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { cli, json } from "../cli/testing"
import { audienceDesk, keep, tool } from "../core/filing/promote.testing"
import { matchGrant, measureOf } from "../core/grant/match"
import { removeTemporaryFolders } from "../core/layout/load.testing"
import { invoke } from "../core/tool"
import { put } from "../core/writes/writes.testing"
import { nativeTool } from "./native.testing"
import { PROJECT_PROFILE } from "./profile"
import { promotionDesk } from "./promotion-prompts.testing"
import { PACKAGE_TOOLS } from "./tools"

const TOOL = "desk_draft_promote"
const spec = PACKAGE_TOOLS.find((one) => one.id === TOOL)!

afterEach(removeTemporaryFolders)

const ENGLISH = [
  'About to move several items into "Projects/Acme"',
  "",
  "--- Details ---",
  "",
  "Count: 2",
  "Wider audience: private → shared",
  "Replaces: 1 file that goes into the trash",
  "Instructions: 1 item with files that agents take for instructions",
  "Links: 1 link that may lead nowhere afterwards",
  "New folders: 2",
  "Size: 1.2 kB in 3 files",
  "",
  "--- Items ---",
  "",
  "drafts/site/",
  "  prices.csv → docs/prices.csv  3 B  (wider audience, replace)",
  "Projects/Acme/drafts/site/",
  "  shots/ → assets/2026/shots/  1.2 kB  (instructions, links, new folder)",
]

describe("the question before items are kept", () => {
  test("shows what goes where, names no target and cannot be saved", async () => {
    const { file, items } = await promotionDesk()
    const { asked, run } = await nativeTool(TOOL, { layout_file: file })
    await run({ items })
    expect([asked[0]!.action, asked[0]!.resources, asked[0]!.save]).toEqual([TOOL, ["*"], []])
    expect(asked[0]!.metadata!.message).toBe(ENGLISH.join("\n"))
  })

  test("speaks Japanese", async () => {
    const { file, items } = await promotionDesk()
    const { asked, run } = await nativeTool(TOOL, { layout_file: file, language: "ja" })
    await run({ items })
    expect(asked[0]!.metadata!.message).toBe(
      [
        '複数の項目を "Projects/Acme" に移そうとしています',
        "",
        "--- 詳細 ---",
        "",
        "件数: 2",
        "公開範囲の拡大: private → shared",
        "置き換え: 1 ファイル（ゴミ箱に移ります）",
        "指示ファイル: 1 項目（エージェントが指示として読むファイルを含む）",
        "リンク: 1 個（移動後に参照先が見つからない可能性あり）",
        "新しいフォルダ: 2",
        "サイズ: 1.2 kB（3 ファイル）",
        "",
        "--- 項目 ---",
        "",
        ...ENGLISH.slice(14),
      ].join("\n"),
    )
  })

  test("names the one item and the project, and no number", async () => {
    const { file, items } = await promotionDesk()
    const { asked, run } = await nativeTool(TOOL, { layout_file: file })
    await run({ items: [items[0]] })
    const message = String(asked[0]!.metadata!.message)
    expect(message).toStartWith('About to move "prices.csv" into "Projects/Acme"\n')
    expect(message).not.toContain("Count:")
    expect(message).not.toContain("Instructions:")
    expect(message).not.toContain("New folders:")
  })

  test("counts a folder that two items need once", async () => {
    const { root, file } = await promotionDesk()
    for (const name of ["a", "b"]) await put(root, `drafts/site/${name}`)
    const { asked, run } = await nativeTool(TOOL, { layout_file: file })
    const items = ["a", "b"].map((name) => ({
      from: `drafts/site/${name}`,
      to: `Projects/Acme/docs/both/${name}`,
      wider_audience: "shared",
    }))
    await run({ items })
    expect(asked[0]!.metadata!.message).toContain("\nNew folders: 1\n")
  })

  test("says how many links are cut, and each old audience once, the wider first", async () => {
    const { root, file } = await promotionDesk()
    writeFileSync(join(root, "drafts/site/more.csv"), "x")
    mkdirSync(join(root, "Projects/Ledger/drafts/site/pair"), { recursive: true })
    for (const name of ["a", "b"]) symlinkSync("../out", join(root, `Projects/Ledger/drafts/site/pair/${name}`))
    const { asked, run } = await nativeTool(TOOL, { layout_file: file })
    const audience = { wider_audience: "shared" }
    await run({
      items: [
        { from: "drafts/site/more.csv", to: "Projects/Acme/docs/more.csv", ...audience },
        { from: "Projects/Ledger/drafts/site/pair", to: "Projects/Acme/docs/pair", ...audience },
      ],
    })
    const message = String(asked[0]!.metadata!.message)
    expect(message).toContain("Wider audience: private → shared\n")
    expect(message).toContain("Links: 2 links that may lead nowhere afterwards\n")
  })

  const OTHERS_EN = "Wider audience: shared → shared, others than now\n"

  test.each([
    { from: ["shared"], to: "shared", language: "en", said: OTHERS_EN },
    {
      from: ["shared"],
      to: "shared",
      language: "ja",
      said: "公開範囲の拡大: shared → shared（見る相手が変わります）\n",
    },
    {
      from: ["private", "shared"],
      to: "shared",
      language: "en",
      said: ": shared, private → shared, others than now\n",
    },
    { from: ["restricted"], to: "restricted", language: "en", said: ": restricted → restricted, others than now\n" },
  ])("says in $language that others will see it, from $from to $to", async ({ from, to, language, said }) => {
    const { root, file } = await audienceDesk()
    const items = from.map((audience) => ({
      from: `Work/one-${audience}/drafts/job/${audience}`,
      to: `Work/two-${to}/docs/${audience}`,
      wider_audience: to,
    }))
    for (const item of items) await put(root, item.from)
    const { asked, run } = await nativeTool(TOOL, { layout_file: file, language, clearance: "restricted" })
    await run({ items })
    expect(asked[0]!.metadata!.message).toContain(said)
  })

  const PROJECT_SWAPPED = (root: string) => {
    renameSync(join(root, "Projects/Acme"), join(root, "aside"))
    mkdirSync(join(root, "Projects/Acme/docs"), { recursive: true })
  }

  test.each([
    ["the item", (root: string) => writeFileSync(join(root, "drafts/site/prices.csv"), "other")],
    ["what lies at the place", (root: string) => writeFileSync(join(root, "Projects/Acme/docs/prices.csv"), "edited")],
    ["the project's folder", PROJECT_SWAPPED],
  ])("does not run a call where %s changed after it was asked", async (_, change) => {
    const { root, file, items } = await promotionDesk()
    const { run } = await nativeTool(TOOL, { layout_file: file }, () => change(root))
    await expect(run({ items: [items[0]] })).rejects.toThrow("what its approval showed changed before it could run")
    expect(existsSync(join(root, "drafts/site/prices.csv"))).toBe(true)
  })

  test("does not run a call where the project's mark got wider after it was asked", async () => {
    const { root, file, items } = await promotionDesk()
    const widen = () => writeFileSync(file, readFileSync(file, "utf8").replace('"shared"', '"public"'))
    const { run } = await nativeTool(TOOL, { layout_file: file }, widen)
    await expect(run({ items: [items[0]] })).rejects.toThrow()
    expect(existsSync(join(root, "drafts/site/prices.csv"))).toBe(true)
  })

  test("is not asked where a call cannot run", async () => {
    const { file, items } = await promotionDesk()
    const { asked, run } = await nativeTool(TOOL, { layout_file: file })
    const { wider_audience, ...unnamed } = items[0]!
    await expect(run({ items: [unnamed] })).rejects.toThrow("wider_audience")
    expect(asked).toEqual([])
  })
})

describe("a change between the compare of the approval and the run", () => {
  async function approvedThen(change: (root: string) => void) {
    const { root, file, items } = await promotionDesk()
    const context = { cwd: "/", options: { layout_file: file } }
    const described = await spec.describe!({ items }, context)
    change(root)
    return { root, run: invoke(spec, { items }, { ...context, described }) }
  }

  test("makes the call stale, and nothing moves", async () => {
    const { root, run } = await approvedThen((root) => writeFileSync(join(root, "drafts/site/prices.csv"), "other"))
    await expect(run).rejects.toMatchObject({
      code: "stale",
      message: "What the approval showed has changed. Look at the items again, then repeat the call.",
    })
    expect(existsSync(join(root, "Projects/Acme/drafts/site/shots"))).toBe(true)
  })

  test("is none where the items are as they were approved", async () => {
    const { run } = await approvedThen(() => {})
    expect(await run).toMatchObject({ totals: { items: 2 } })
  })
})

describe("the form of an MCP client", () => {
  test("says what the prompt says, and nothing moves where it is declined", async () => {
    const { root, file, items } = await promotionDesk()
    const asked: unknown[] = []
    const confirm = async (request: unknown) => {
      asked.push(request)
      return false
    }
    await expect(keep(file, items, {}, { confirm })).rejects.toMatchObject({ code: "declined" })
    const facts = ENGLISH.slice(4, 11)
    expect(asked).toEqual([{ tool: tool.id, message: [ENGLISH[0], ...facts, "", ...ENGLISH.slice(14)].join("\n") }])
    expect(existsSync(join(root, "drafts/site/prices.csv"))).toBe(true)
  })
})

describe("a grant", () => {
  test("sees the paths as the desk spells them, and what the call may do", async () => {
    const { file, items } = await promotionDesk()
    const lower = [{ ...items[0]!, to: "projects/acme/DOCS/prices.csv" }, items[1]!]
    expect(await spec.measure!({ items: lower }, { cwd: "/", options: { layout_file: file } })).toEqual({
      from: items.map(({ from }) => from),
      to: items.map(({ to }) => to),
      items: 2,
      replace: true,
      wider_audience: ["shared", "none"],
      instruction_files: true,
    })
  })

  /** What a grant that limits the audiences to these answers to the call's items of these numbers. */
  async function matched(audiences: string[], numbers: number[]) {
    const { file, items } = await promotionDesk()
    const called = { items: numbers.map((number) => items[number]) }
    const measured = await spec.measure!(called, { cwd: "/", options: { layout_file: file } })
    const grant = {
      id: "g1",
      tool: TOOL,
      targets: ["*"],
      bounds: { wider_audience: audiences },
      rate: null,
      created_at: "2026-05-31T12:00:00Z",
      expires_at: "2026-06-30T12:00:00Z",
      reason: "filing",
    }
    return matchGrant({
      call: { tool: TOOL, targets: ["*"], measure: measureOf(spec.bounds!, measured) },
      bounds: spec.bounds,
      grants: [grant],
      now: new Date("2026-06-01T12:00:00Z"),
      used: () => 0,
    })
  }

  // The first item goes to a wider audience, which is shared, and the second to none.
  test.each([
    [["none"], [1]],
    [["shared"], [0]],
    [
      ["none", "shared"],
      [0, 1],
    ],
  ])("that allows %j covers the items %j", async (audiences, numbers) => {
    expect((await matched(audiences, numbers)).covered).toBe(true)
  })

  test.each([
    [["none"], [0]],
    [["none"], [0, 1]],
    [["shared"], [1]],
    [["none", "public"], [0]],
  ])("that allows %j covers no call with the items %j", async (audiences, numbers) => {
    const refused = await matched(audiences, numbers)
    expect(refused.covered ? undefined : refused.error.details).toMatchObject({
      reason: "bound",
      bound: "wider_audience",
    })
  })
})

test("the command line gives it no target that could be saved", async () => {
  const { file, items } = await promotionDesk()
  const run = await cli(["target", TOOL, "--cwd", "/", "--layout-file", file], JSON.stringify({ items }), {
    specs: PACKAGE_TOOLS,
    profile: PROJECT_PROFILE,
    env: {},
  })
  expect(json(run).resources).toEqual(["*"])
})
