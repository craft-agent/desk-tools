import { afterEach, describe, expect, test } from "bun:test"
import { existsSync, writeFileSync } from "node:fs"
import { rm } from "node:fs/promises"
import { join } from "node:path"
import { cli, json } from "../cli/testing"
import { removeTemporaryFolders } from "../core/layout/load.testing"
import { bring, letGo, tool } from "../core/trash/restore.testing"
import { put, writesDesk } from "../core/writes/writes.testing"
import { nativeTool } from "./native.testing"
import { PROJECT_PROFILE } from "./profile"
import { PACKAGE_TOOLS } from "./tools"

const TOOL = "desk_trash_restore"
const DRAFTS = "Projects/Acme/drafts"

afterEach(removeTemporaryFolders)

/** A draft folder with instructions and a note that were let go, with another note at the note's place by now. */
async function desk() {
  const made = await writesDesk()
  await put(made.root, `${DRAFTS}/job/AGENTS.md`, "a".repeat(1200))
  await put(made.root, `${DRAFTS}/note.md`, "note")
  const [job, note] = await letGo(made.file, [`${DRAFTS}/job`, `${DRAFTS}/note.md`])
  await put(made.root, `${DRAFTS}/note.md`, "newer")
  const items = [
    { ...job!, instruction_files: true as const },
    { ...note!, replace: true as const },
  ]
  return { ...made, items }
}

const ENGLISH = [
  "About to bring several items back",
  "",
  "--- Details ---",
  "",
  "Count: 2",
  "Replaces: 1 file that goes into the trash",
  "Instructions: 1 item with files that agents take for instructions",
  "Size: 1.2 kB in 2 files",
  "",
  "--- Items ---",
  "",
  "Projects/Acme/drafts/",
  "  job/  1.2 kB  (instructions)",
  "  note.md  4 B  (replace)",
]

describe("the question before items come back", () => {
  test("shows what comes back where, names no target and cannot be saved", async () => {
    const { file, items } = await desk()
    const { asked, run } = await nativeTool(TOOL, { layout_file: file })
    await run({ items })
    expect([asked[0]!.action, asked[0]!.resources, asked[0]!.save]).toEqual([TOOL, ["*"], []])
    expect(asked[0]!.metadata!.message).toBe(ENGLISH.join("\n"))
  })

  test("speaks Japanese", async () => {
    const { file, items } = await desk()
    const { asked, run } = await nativeTool(TOOL, { layout_file: file, language: "ja" })
    await run({ items })
    expect(asked[0]!.metadata!.message).toBe(
      [
        "複数の項目を元の場所に戻そうとしています",
        "",
        "--- 詳細 ---",
        "",
        "件数: 2",
        "置き換え: 1 ファイル（ゴミ箱に移ります）",
        "指示ファイル: 1 項目（エージェントが指示として読むファイルを含む）",
        "サイズ: 1.2 kB（2 ファイル）",
        "",
        "--- 項目 ---",
        "",
        "Projects/Acme/drafts/",
        "  job/  1.2 kB  (instructions)",
        "  note.md  4 B  (replace)",
      ].join("\n"),
    )
  })

  test("marks each item that holds instructions on its own line, two of one name among them", async () => {
    const { root, file } = await writesDesk()
    const paths = [`${DRAFTS}/AGENTS.md`, "Projects/Ledger/drafts/AGENTS.md"]
    for (const path of paths) await put(root, path)
    const items = await letGo(file, paths)
    await put(root, paths[0]!)
    const { asked, run } = await nativeTool(TOOL, { layout_file: file })
    await run({ items: items.map((item) => ({ ...item, replace: true, instruction_files: true })) })
    const message = String(asked[0]!.metadata!.message)
    expect(message).toContain("Instructions: 2 items with files that agents take for instructions\n")
    expect(message).toContain("Projects/Acme/drafts/\n  AGENTS.md  1 B  (replace, instructions)\n")
    expect(message).toContain("Projects/Ledger/drafts/\n  AGENTS.md  1 B  (instructions)")
  })

  test("names the one item by the name it had", async () => {
    const { file, items } = await desk()
    const { asked, run } = await nativeTool(TOOL, { layout_file: file, language: "ja" })
    await run({ items: [items[1]] })
    expect(String(asked[0]!.metadata!.message)).toStartWith('"note.md" を元の場所に戻そうとしています')
  })

  test.each([
    ["the entry", (root: string, entry: string) => writeFileSync(join(root, entry, "item/note.md"), "other")],
    ["what lies at the place", (root: string) => writeFileSync(join(root, `${DRAFTS}/note.md`), "edited")],
  ])("does not run a call where %s changed after it was asked", async (_, change) => {
    const { root, file, items } = await desk()
    const { run } = await nativeTool(TOOL, { layout_file: file }, () => change(root, items[1]!.entry))
    await expect(run({ items: [items[1]] })).rejects.toThrow("what its approval showed changed before it could run")
    expect(existsSync(join(root, `${items[1]!.entry}/item/note.md`))).toBe(true)
  })

  test("is not asked where the entry is gone", async () => {
    const { root, file, items } = await desk()
    const { asked, run } = await nativeTool(TOOL, { layout_file: file })
    await rm(join(root, items[1]!.entry), { recursive: true })
    await expect(run({ items: [items[1]] })).rejects.toThrow("There is no entry")
    expect(asked).toEqual([])
  })

  test("is not asked where a call cannot run", async () => {
    const { file, items } = await desk()
    const { asked, run } = await nativeTool(TOOL, { layout_file: file })
    await expect(run({ items: [{ entry: items[0]!.entry, to: items[0]!.to }] })).rejects.toThrow("instruction_files")
    expect(asked).toEqual([])
  })
})

describe("the form of an MCP client", () => {
  test("says what the prompt says, and nothing moves where it is declined", async () => {
    const { root, file, items } = await desk()
    const asked: unknown[] = []
    const confirm = async (request: unknown) => {
      asked.push(request)
      return false
    }
    await expect(bring(file, items, {}, { confirm })).rejects.toMatchObject({ code: "declined" })
    const [headline, , , , ...facts] = ENGLISH.slice(0, 8)
    expect(asked).toEqual([{ tool: tool.id, message: [headline, ...facts, "", ...ENGLISH.slice(11)].join("\n") }])
    expect(existsSync(join(root, `${DRAFTS}/job`))).toBe(false)
  })
})

test("a grant sees the trashes and the places by their paths, and what the call may do", async () => {
  const { file, items } = await desk()
  const spec = PACKAGE_TOOLS.find((one) => one.id === TOOL)!
  const lower = [{ ...items[0]!, entry: items[0]!.entry.replace("Projects/Acme", "projects/acme") }, items[1]!]
  expect(await spec.measure!({ items: lower }, { cwd: "/", options: { layout_file: file } })).toEqual({
    from: items.map(({ entry }) => entry),
    to: items.map(({ to }) => to),
    items: 2,
    replace: true,
    instruction_files: true,
  })
})

test("the command line gives it no target that could be saved", async () => {
  const { file, items } = await desk()
  const run = await cli(["target", TOOL, "--cwd", "/", "--layout-file", file], JSON.stringify({ items }), {
    specs: PACKAGE_TOOLS,
    profile: PROJECT_PROFILE,
    env: {},
  })
  expect(json(run).resources).toEqual(["*"])
})
