import { afterEach, describe, expect, test } from "bun:test"
import { existsSync, writeFileSync } from "node:fs"
import { writeFile } from "node:fs/promises"
import { join } from "node:path"
import { cli, json } from "../cli/testing"
import { removeTemporaryFolders } from "../core/layout/load.testing"
import { invoke } from "../core/tool"
import { put, writesDesk } from "../core/writes/writes.testing"
import { nativeTool } from "./native.testing"
import { PROJECT_PROFILE } from "./profile"
import { PACKAGE_TOOLS } from "./tools"

const TOOL = "desk_trash_add"
const DRAFTS = "Projects/Acme/drafts"

afterEach(removeTemporaryFolders)

async function desk() {
  const made = await writesDesk()
  await put(made.root, `${DRAFTS}/job/a.txt`, "a".repeat(1200))
  await put(made.root, `${DRAFTS}/note.md`, "note")
  return made
}

const ARGS = { paths: [`${DRAFTS}/job`, `${DRAFTS}/note.md`] }

describe("the question before items are let go", () => {
  test("shows what was found, names no target and cannot be saved", async () => {
    const { file } = await desk()
    const { asked, run } = await nativeTool(TOOL, { layout_file: file })
    await run(ARGS)
    expect([asked[0]!.action, asked[0]!.resources, asked[0]!.save]).toEqual([TOOL, ["*"], []])
    expect(asked[0]!.metadata!.message).toBe(
      [
        "About to move several items into the trash",
        "",
        "--- Details ---",
        "",
        "Count: 2",
        "Way back: restorable until a person empties the trash",
        "Size: 1.2 kB in 2 files",
        "",
        "--- Items ---",
        "",
        "Projects/Acme/drafts/",
        "  job/  1.2 kB",
        "  note.md  4 B",
      ].join("\n"),
    )
  })

  test("speaks the language that is set, and names the one item", async () => {
    const { file } = await desk()
    const { asked, run } = await nativeTool(TOOL, { layout_file: file, language: "ja" })
    await run({ paths: [`${DRAFTS}/note.md`] })
    expect(asked[0]!.metadata!.message).toBe(
      [
        '"note.md" をゴミ箱に移そうとしています',
        "",
        "--- 詳細 ---",
        "",
        "元に戻す: ゴミ箱を空にするまで戻せます",
        "サイズ: 4 B",
        "",
        "--- 項目 ---",
        "",
        "Projects/Acme/drafts/",
        "  note.md  4 B",
      ].join("\n"),
    )
  })

  test("says in Japanese how many files there are", async () => {
    const { file } = await desk()
    const { asked, run } = await nativeTool(TOOL, { layout_file: file, language: "ja" })
    await run(ARGS)
    const message = String(asked[0]!.metadata!.message)
    expect(message).toContain("件数: 2")
    expect(message).toContain("サイズ: 1.2 kB（2 ファイル）")
  })

  test("is not asked where the list is too long for the prompt that is set", async () => {
    const { root, file } = await desk()
    const long = `${DRAFTS}/${"long".repeat(20)}`
    await put(root, long)
    const { asked, run } = await nativeTool(TOOL, { layout_file: file, prompt_max_chars: 300 })
    const paths = [...ARGS.paths, long]
    await expect(run({ paths })).rejects.toThrow("The list of these 3 items is longer than a person can read")
    expect(asked).toEqual([])
    expect(existsSync(join(root, `${DRAFTS}/note.md`))).toBe(true)
  })

  test("is not asked where the list is longer than the text of any prompt", async () => {
    const { root, file } = await desk()
    const paths = Array.from({ length: 12 }, (_, index) => `${DRAFTS}/${"long".repeat(50)}-${index}`)
    for (const path of paths) await put(root, path)
    const { asked, run } = await nativeTool(TOOL, { layout_file: file })
    await expect(run({ paths })).rejects.toThrow("The list of these 12 items is longer")
    expect(asked).toEqual([])
  })

  test("shows a line break in a name as a mark", async () => {
    const { root, file } = await desk()
    await put(root, `${DRAFTS}/two\nlines`)
    const { asked, run } = await nativeTool(TOOL, { layout_file: file })
    await run({ paths: [`${DRAFTS}/two\nlines`] })
    const message = String(asked[0]!.metadata!.message)
    expect(message).toStartWith('About to move "two<U+000A>lines" into the trash')
    expect(message).toContain("\n  two<U+000A>lines  1 B")
  })

  test("does not run a call whose item changed after it was asked", async () => {
    const { root, file } = await desk()
    const { run } = await nativeTool(TOOL, { layout_file: file }, () =>
      writeFileSync(join(root, `${DRAFTS}/job/a.txt`), "other"),
    )
    await expect(run(ARGS)).rejects.toThrow("what its approval showed changed before it could run")
    expect(existsSync(join(root, `${DRAFTS}/note.md`))).toBe(true)
  })

  test("is refused before it is asked where a path is out of reach", async () => {
    const { file } = await desk()
    const { asked, run } = await nativeTool(TOOL, { layout_file: file })
    await expect(run({ paths: ["Projects/Acme/docs"] })).rejects.toThrow("is out of reach")
    expect(asked).toEqual([])
  })
})

describe("a change between the compare of the approval and the run", () => {
  async function approvedThen(change: (root: string) => Promise<unknown>) {
    const { root, file } = await desk()
    const spec = PACKAGE_TOOLS.find((tool) => tool.id === TOOL)!
    const ctx = { cwd: "/", options: { layout_file: file } }
    const described = await spec.describe!(ARGS, ctx)
    await change(root)
    return { root, run: invoke(spec, ARGS, { ...ctx, described }) }
  }

  test("makes the call stale, and nothing moves", async () => {
    const { root, run } = await approvedThen((root) => writeFile(join(root, `${DRAFTS}/job/a.txt`), "other"))
    await expect(run).rejects.toMatchObject({
      code: "stale",
      message: "What the approval showed has changed. Look at the items again, then repeat the call.",
    })
    expect(existsSync(join(root, `${DRAFTS}/note.md`))).toBe(true)
  })

  test("is none where the items are as they were approved", async () => {
    const { run } = await approvedThen(async () => {})
    expect(await run).toMatchObject({ totals: { items: 2 } })
  })
})

test("a grant over the tool sees each path as the desk holds it, and how many there are", async () => {
  const { root, file } = await desk()
  await writeFile(join(root, `${DRAFTS}/job/b.txt`), "b")
  const spec = PACKAGE_TOOLS.find((tool) => tool.id === TOOL)!
  const args = { paths: [`projects/acme/drafts/job/b.txt`] }
  expect(await spec.measure!(args, { cwd: "/", options: { layout_file: file } })).toEqual({
    from: [`${DRAFTS}/job/b.txt`],
    items: 1,
  })
})

test("the command line gives it no target that could be saved", async () => {
  const { file } = await desk()
  const run = await cli(["target", TOOL, "--cwd", "/", "--layout-file", file], JSON.stringify(ARGS), {
    specs: PACKAGE_TOOLS,
    profile: PROJECT_PROFILE,
    env: {},
  })
  expect(json(run).resources).toEqual(["*"])
})
