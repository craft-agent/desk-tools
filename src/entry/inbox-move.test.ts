import { afterEach, describe, expect, test } from "bun:test"
import { existsSync, readdirSync, rmSync } from "node:fs"
import { symlink } from "node:fs/promises"
import { join } from "node:path"
import { sort, tool } from "../core/filing/move.testing"
import { deskOf, removeTemporaryFolders } from "../core/layout/load.testing"
import { put } from "../core/writes/writes.testing"
import { ALL_TRANSLATIONS } from "../words"
import { nativeTool } from "./native.testing"
import { PACKAGE_TOOLS } from "./tools"

const TOOL = "desk_inbox_move"
const spec = PACKAGE_TOOLS.find((one) => one.id === TOOL)!

afterEach(removeTemporaryFolders)

const DRAFT = "Projects/Acme/drafts/job"

/**
 * A desk and two items whose move has every fact and mark: a file that reaches a
 * wider audience and replaces another, and a folder out of an item with
 * instructions and a link that is cut, which needs new folders.
 */
async function moveDesk() {
  const projects = [{ name: "Acme", audience: "shared" }]
  const areas = [{ name: "Projects", form: { kept: ["docs"] }, projects }]
  const { root, file } = await deskOf(areas, [DRAFT])
  const shots = "inbox/mail/unpacked/shots"
  await put(root, "inbox/mail/prices.csv", "a,b")
  await put(root, `${DRAFT}/prices.csv`, "old")
  await put(root, `${shots}/AGENTS.md`, "a".repeat(1200))
  await symlink("../../x", join(root, shots, "out"))
  const items = [
    { from: "inbox/mail/prices.csv", to: `${DRAFT}/prices.csv`, replace: true as const, wider_audience: "shared" },
    { from: shots, to: `${DRAFT}/assets/2026/shots`, instruction_files: true as const, wider_audience: "shared" },
  ]
  return { root, file, items }
}

const ENGLISH = [
  `About to move several items into "${DRAFT}"`,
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
  "inbox/mail/",
  "  prices.csv → prices.csv  3 B  (wider audience, replace)",
  "inbox/mail/unpacked/",
  "  shots/ → assets/2026/shots/  1.2 kB  (wider audience, instructions, links, new folder)",
]

describe("the question before items are sorted", () => {
  test("shows what goes where below the draft, names no target and cannot be saved", async () => {
    const { file, items } = await moveDesk()
    const { asked, run } = await nativeTool(TOOL, { layout_file: file })
    await run({ items })
    expect([asked[0]!.action, asked[0]!.resources, asked[0]!.save]).toEqual([TOOL, ["*"], []])
    expect(asked[0]!.metadata!.message).toBe(ENGLISH.join("\n"))
  })

  test("speaks Japanese", async () => {
    const { file, items } = await moveDesk()
    const { asked, run } = await nativeTool(TOOL, { layout_file: file, language: "ja" })
    await run({ items })
    expect(asked[0]!.metadata!.message).toBe(
      [
        `複数の項目を "${DRAFT}" に移そうとしています`,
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
    expect([ALL_TRANSLATIONS.ja![spec.title], ALL_TRANSLATIONS.ja![spec.intent!]]).toEqual([
      "受信箱から仕分ける",
      "受信箱の項目を移そうとしています",
    ])
  })

  test("names the one item and the project that it is kept in", async () => {
    const { file } = await moveDesk()
    const { asked, run } = await nativeTool(TOOL, { layout_file: file })
    const to = "Projects/Acme/docs/prices.csv"
    await run({ items: [{ from: "inbox/mail/prices.csv", to, wider_audience: "shared" }] })
    const message = String(asked[0]!.metadata!.message)
    expect(message).toStartWith('About to move "prices.csv" into "Projects/Acme"\n')
    expect(message).toContain("  prices.csv → docs/prices.csv  3 B  (wider audience, new folder)")
    expect(message).not.toContain("Count:")
  })

  test.each([
    ["en", "Into"],
    ["ja", "移動先"],
  ])("names a draft in full whose path the headline cuts, in %s", async (language, label) => {
    const job = "Projects/Acme/drafts/20260401-price-list-for-the-spring-campaign-in-northern-europe-retail"
    const { root, file } = await moveDesk()
    await put(root, `${job}/notes.md`)
    const { asked, run } = await nativeTool(TOOL, { layout_file: file, language })
    const kept = { from: "inbox/mail/prices.csv", to: `${job}/prices.csv`, wider_audience: "shared" }
    await run({ items: [kept] })
    await run({
      items: [{ from: "inbox/mail/unpacked/shots/AGENTS.md", to: `${DRAFT}/a.md`, wider_audience: "shared" }],
    })
    const [long, short] = asked.map(({ metadata }) => String(metadata!.message))
    expect(long).toContain(`\n${label}: ${job}\n`)
    expect(short).not.toContain(`\n${label}: `)
  })

  test("does not run a call where the draft went after it was asked", async () => {
    const { root, file, items } = await moveDesk()
    const gone = () => rmSync(join(root, DRAFT), { recursive: true })
    const { run } = await nativeTool(TOOL, { layout_file: file }, gone)
    await expect(run({ items: [items[0]] })).rejects.toThrow(`There is no draft "${DRAFT}"`)
    expect(existsSync(join(root, DRAFT))).toBe(false)
    expect(readdirSync(join(root, "inbox/mail")).sort()).toEqual(["prices.csv", "unpacked"])
  })
})

describe("the form of an MCP client", () => {
  test("says what the prompt says, and nothing moves where it is declined", async () => {
    const { root, file, items } = await moveDesk()
    const asked: unknown[] = []
    const confirm = async (request: unknown) => {
      asked.push(request)
      return false
    }
    await expect(sort(file, items, {}, { confirm })).rejects.toMatchObject({ code: "declined" })
    const message = [ENGLISH[0], ...ENGLISH.slice(4, 11), "", ...ENGLISH.slice(14)].join("\n")
    expect(asked).toEqual([{ tool: tool.id, message }])
    expect(existsSync(join(root, "inbox/mail/prices.csv"))).toBe(true)
  })
})

describe("a grant", () => {
  test("sees where the items come from and go to, and what the call may do", async () => {
    const { file, items } = await moveDesk()
    const lower = [{ ...items[0]!, to: "projects/acme/DRAFTS/job/prices.csv" }, items[1]!]
    expect(await spec.measure!({ items: lower }, { cwd: "/", options: { layout_file: file } })).toEqual({
      from: items.map(({ from }) => from),
      to: items.map(({ to }) => to),
      items: 2,
      replace: true,
      wider_audience: ["shared"],
      instruction_files: true,
    })
  })

  test("can bound what a promotion's can", () => {
    const promotion = PACKAGE_TOOLS.find((one) => one.id === "desk_draft_promote")!
    expect(Object.keys(spec.bounds!)).toEqual(Object.keys(promotion.bounds!))
  })
})
