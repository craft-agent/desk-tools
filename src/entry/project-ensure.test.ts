import { afterEach, describe, expect, test } from "bun:test"
import { existsSync, mkdirSync } from "node:fs"
import { join } from "node:path"
import { cli, json } from "../cli/testing"
import { matchGrant, measureOf } from "../core/grant/match"
import { removeTemporaryFolders } from "../core/layout/load.testing"
import { context, execute, formDesk, tool } from "../core/projects/ensure.testing"
import { cardDesk } from "../core/projects/known.testing"
import { invoke } from "../core/tool"
import { nativeTool } from "./native.testing"
import { PROJECT_PROFILE } from "./profile"
import { PACKAGE_TOOLS } from "./tools"

const TOOL = "desk_project_ensure"
const ARGS = { area: "Projects", name: "Acme", names: ["AGS"] }

afterEach(removeTemporaryFolders)

const ENGLISH = [
  'About to make the project "Projects/Acme"',
  "",
  "--- Details ---",
  "",
  "Audience: private",
  "Folders: Projects/Acme, Projects/Acme/docs, Projects/Acme/data, cards, cards/Projects",
  "Record: cards/Projects/Acme.json",
  "",
  "--- Record ---",
  "",
  "{",
  '  "version": 1,',
  '  "names": [',
  '    "AGS"',
  "  ]",
  "}",
  "",
]

async function asked(file: string, args: Record<string, unknown>, options: Record<string, unknown> = {}) {
  const { asked, run } = await nativeTool(TOOL, { layout_file: file, toolsets: ["projects"], ...options })
  await run(args)
  return String(asked[0]!.metadata!.message)
}

describe("the question before a project is made", () => {
  test("shows who may see it, what is made and the record, names no target and cannot be saved", async () => {
    const { file } = await formDesk()
    const { asked, run } = await nativeTool(TOOL, { layout_file: file, toolsets: ["projects"] })
    await run(ARGS)
    expect([asked[0]!.action, asked[0]!.resources, asked[0]!.save]).toEqual([TOOL, ["*"], []])
    expect(asked[0]!.metadata!.message).toBe(ENGLISH.join("\n"))
  })

  test("speaks Japanese", async () => {
    const { file } = await formDesk()
    expect(await asked(file, ARGS, { language: "ja" })).toBe(
      [
        'プロジェクト "Projects/Acme" を作成しようとしています',
        "",
        "--- 詳細 ---",
        "",
        "公開範囲: private",
        "フォルダ: Projects/Acme, Projects/Acme/docs, Projects/Acme/data, cards, cards/Projects",
        "記録: cards/Projects/Acme.json",
        "",
        "--- 記録 ---",
        "",
        ...ENGLISH.slice(10),
      ].join("\n"),
    )
  })

  test.each([
    ["en", 'About to complete the project "Projects/Acme"', "Folders: Projects/Acme/data"],
    ["ja", 'プロジェクト "Projects/Acme" の不足分を作成しようとしています', "フォルダ: Projects/Acme/data"],
  ])("says in %s that a project that is there is completed", async (language, headline, folders) => {
    const { file } = await formDesk(["Projects/Acme/docs"])
    const message = await asked(file, { area: "Projects", name: "Acme" }, { language })
    expect(message.split("\n")[0]).toBe(headline)
    expect(message).toContain(folders)
    expect(message).not.toContain(language === "ja" ? "--- 記録 ---" : "--- Record ---")
  })

  test.each([
    ["en", 'About to record the project "Projects/Acme"', { name: "Acme", names: ["AGS"] }],
    ["ja", 'プロジェクト "Projects/Acme" の記録を作成しようとしています', { name: "Acme", names: ["AGS"] }],
    ["en", 'About to record the project "Projects/OldShop"', { name: "OldShop", no_folder: true }],
  ])("says in %s that nothing but a record is made: %s", async (language, headline, args) => {
    const { file } = await formDesk(["Projects/Acme/docs", "Projects/Acme/data"])
    const message = await asked(file, { area: "Projects", ...args }, { language })
    expect(message.split("\n")[0]).toBe(headline)
  })

  test.each([
    ["en", 'Nothing is missing in the project "Projects/Acme"'],
    ["ja", 'プロジェクト "Projects/Acme" に不足しているものはありません'],
  ])("says in %s that nothing is missing", async (language, headline) => {
    const { file } = await formDesk(["Projects/Acme/docs", "Projects/Acme/data"])
    const message = await asked(file, { area: "Projects", name: "Acme" }, { language })
    expect(message.split("\n")[0]).toBe(headline)
    expect(message).not.toContain("Folders")
    expect(message).not.toContain("フォルダ")
  })

  test.each([
    ["en", "Shared with: Projects/Quay"],
    ["ja", "同じ名前・リポジトリのプロジェクト: Projects/Quay"],
  ])("names in %s the projects that have a name of it, where the call says so", async (language, fact) => {
    const records = { "Projects/Quay": { names: ["AGS"] } }
    const { file } = await cardDesk([{ name: "Projects" }], ["Projects/Quay"], records)
    expect(await asked(file, { ...ARGS, shared_name: true }, { language })).toContain(fact)
  })

  test.each([
    ["en", "Shared with: Projects/Quay"],
    ["ja", "同じ名前・リポジトリのプロジェクト: Projects/Quay"],
  ])("shows in %s the addresses alone, and who names one of them", async (language, fact) => {
    const records = { "Projects/Quay": { repositories: ["github.com/acme/shop"] } }
    const { file } = await cardDesk([{ name: "Projects" }], ["Projects/Quay"], records)
    const repositories = ["https://jane:hunter2@GitHub.com/acme/shop.git", "!git@github.com:acme/old.git"]
    const message = await asked(file, { area: "Projects", name: "Acme", repositories }, { language })
    expect(message).toContain(fact)
    expect(message).toContain('"github.com/acme/shop",\n    "!github.com/acme/old"\n')
    expect(message).not.toMatch(/jane|hunter2/)
  })

  test("is not asked where the call cannot run", async () => {
    const { file } = await formDesk()
    const { asked, run } = await nativeTool(TOOL, { layout_file: file, toolsets: ["projects"] })
    await expect(run({ area: "Projects", name: ".x" })).rejects.toThrow("is no name for a project")
    expect(asked).toEqual([])
  })

  test.each([
    ["a record longer than a prompt's text", { summary: "s".repeat(500), names: Array(20).fill("n".repeat(100)) }, {}],
    ["more than the chat shows", { summary: "s".repeat(300) }, { prompt_max_chars: 300 }],
  ])("is not asked for %s", async (_, fields, options) => {
    const { root, file } = await formDesk()
    const { asked, run } = await nativeTool(TOOL, { layout_file: file, toolsets: ["projects"], ...options })
    const call = run({ ...ARGS, ...fields })
    await expect(call).rejects.toThrow('The record of "Projects/Acme" is longer than a person can read')
    await expect(invoke(tool, { ...ARGS, ...fields }, context(file, options))).rejects.toMatchObject({
      details: { reason: "too_many" },
    })
    expect(asked).toEqual([])
    expect(existsSync(join(root, "Projects/Acme"))).toBe(false)
  })

  test("does not run a call where the folder appeared after it was asked", async () => {
    const { root, file } = await formDesk()
    const appear = () => mkdirSync(join(root, "Projects/Acme"))
    const { run } = await nativeTool(TOOL, { layout_file: file, toolsets: ["projects"] }, appear)
    await expect(run(ARGS)).rejects.toThrow("what its approval showed changed before it could run")
    expect(existsSync(join(root, "cards"))).toBe(false)
  })

  test("makes a run stale that comes with a description of another state", async () => {
    const { root, file } = await formDesk()
    const described = await tool.describe!(tool.input.strict().parse(ARGS), context(file))
    mkdirSync(join(root, "Projects/Acme"))
    await expect(execute(file, ARGS, { ...context(file), described })).rejects.toMatchObject({ code: "stale" })
    expect(existsSync(join(root, "cards"))).toBe(false)
  })
})

describe("an MCP client", () => {
  test("is held to the arguments alone: no form of the tool's own is drawn", async () => {
    const { file } = await formDesk()
    const forms: unknown[] = []
    const confirm = async (request: unknown) => {
      forms.push(request)
      return false
    }
    expect(await invoke(tool, ARGS, { ...context(file), confirm })).toMatchObject({ created: true })
    expect(forms).toEqual([])
  })
})

describe("a grant", () => {
  test("sees the project's path as the desk spells it, and whether a name may be shared", async () => {
    const { file } = await formDesk(["Projects/Acme"])
    const measure = (args: Record<string, unknown>) => tool.measure!(tool.input.strict().parse(args), context(file))
    expect(await measure({ area: "projects", name: "ACME" })).toEqual({
      projects: ["Projects/Acme"],
      shared_name: false,
    })
    expect(await measure({ area: "Projects", name: "Beta", shared_name: true })).toEqual({
      projects: ["Projects/Beta"],
      shared_name: true,
    })
  })

  test.each([
    [{ projects: ["Projects"], shared_name: false }, ARGS, true],
    [{ projects: ["Projects/Acme"] }, ARGS, true],
    [{ projects: ["Projects/Beta"] }, ARGS, false],
    [{ shared_name: false }, { ...ARGS, shared_name: true }, false],
  ])("of %j covers %j: %p", async (bounds, args, covered) => {
    const { file } = await formDesk()
    const measured = await tool.measure!(tool.input.strict().parse(args), context(file))
    const grant = {
      id: "g1",
      tool: TOOL,
      targets: ["*"],
      bounds,
      rate: null,
      created_at: "2026-05-31T12:00:00Z",
      expires_at: "2026-06-30T12:00:00Z",
      reason: "setup",
    }
    const matched = matchGrant({
      call: { tool: TOOL, targets: ["*"], measure: measureOf(tool.bounds!, measured) },
      bounds: tool.bounds,
      grants: [grant],
      now: new Date("2026-06-01T12:00:00Z"),
      used: () => 0,
    })
    expect(matched.covered).toBe(covered)
  })
})

test("the command line gives it no target that could be saved", async () => {
  const { file } = await formDesk()
  const run = await cli(["target", TOOL, "--cwd", "/", "--layout-file", file], JSON.stringify(ARGS), {
    specs: PACKAGE_TOOLS,
    profile: PROJECT_PROFILE,
    env: {},
  })
  expect(json(run).resources).toEqual(["*"])
})
