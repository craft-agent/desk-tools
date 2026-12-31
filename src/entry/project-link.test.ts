import { afterEach, describe, expect, spyOn, test } from "bun:test"
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { cli, json } from "../cli/testing"
import { removeTemporaryFolders } from "../core/layout/load.testing"
import { projectLinkTool } from "../core/links/link"
import { cloneOf, contents, linksDesk } from "../core/links/links.testing"
import { context } from "../core/projects/calls.testing"
import * as search from "../core/repositories/clones"
import { invoke } from "../core/tool"
import { nativeTool } from "./native.testing"
import { PROJECT_PROFILE } from "./profile"
import { PACKAGE_TOOLS } from "./tools"

const TOOL = "desk_project_link"

afterEach(removeTemporaryFolders)

async function desk() {
  const made = await linksDesk()
  const shop = await cloneOf(made.code, "shop", "acme/shop")
  return { ...made, shop }
}

/** A further clone, made at once, as one that comes while a question is open. */
function cloneMeanwhile(code: string) {
  for (const folder of ["objects", "refs"]) mkdirSync(join(code, "web/.git", folder), { recursive: true })
  writeFileSync(join(code, "web/.git/HEAD"), "ref: refs/heads/main\n")
  writeFileSync(join(code, "web/.git/config"), '[remote "origin"]\n\turl = https://github.com/acme/web.git\n')
}

async function asked(file: string, args: Record<string, unknown>, options: Record<string, unknown> = {}) {
  const { asked, run } = await nativeTool(TOOL, { layout_file: file, toolsets: ["projects"], ...options })
  await run(args)
  return asked[0]!
}

describe("the question before the links are put in order", () => {
  test("says what the call does, and can be saved for the folder of the project's links", async () => {
    const { file, folderOf } = await desk()
    const question = await asked(file, { project: "acme" })
    expect([question.action, question.resources, question.save]).toEqual([TOOL, [folderOf()], [folderOf()]])
    expect(question.metadata!.message).toBe(
      [
        "About to put the links to clones in order",
        "",
        "--- Details ---",
        "",
        `Target: ${folderOf()}`,
        "Project: Projects/Acme",
        "Changes: makes what is missing, takes away what is out of date, and touches nothing else",
      ].join("\n"),
    )
  })

  test("has nothing to save where no project is named", async () => {
    const { file } = await desk()
    const question = await asked(file, {})
    expect([question.resources, question.save]).toEqual([["*"], []])
    expect(question.metadata!.message).not.toContain("Project:")
  })

  test("speaks Japanese", async () => {
    const { file, folderOf } = await desk()
    const question = await asked(file, { project: "Acme" }, { language: "ja" })
    expect(question.metadata!.message).toBe(
      [
        "クローンへのリンクを整えようとしています",
        "",
        "--- 詳細 ---",
        "",
        `対象: ${folderOf()}`,
        "プロジェクト: Projects/Acme",
        "変更内容: 足りないリンクを作り、古くなったリンクを消します。ほかのものには触りません。",
      ].join("\n"),
    )
  })

  test("takes no search, and the run links a clone that came in between too", async () => {
    const { file, code, folderOf } = await desk()
    const spy = spyOn(search, "findClones")
    let searchedBeforeTheAnswer: number | undefined
    const meanwhile = () => {
      searchedBeforeTheAnswer = spy.mock.calls.length
      cloneMeanwhile(code)
    }
    const { run } = await nativeTool(TOOL, { layout_file: file, toolsets: ["projects"] }, meanwhile)
    await run({})
    expect([searchedBeforeTheAnswer, spy.mock.calls.length]).toEqual([0, 1])
    spy.mockRestore()
    expect(Object.keys(await contents(folderOf()))).toEqual(["shop", "web"])
  })

  test("is not asked where the call cannot run", async () => {
    const { file } = await linksDesk({ "Projects/Acme": null }, { changes: { clone_links: undefined } })
    const { asked, run } = await nativeTool(TOOL, { layout_file: file, toolsets: ["projects"] })
    await expect(run({})).rejects.toThrow("The layout names no folder for links to clones.")
    expect(asked).toEqual([])
  })
})

describe("the question before a call that changes repositories", () => {
  const CALLS = [
    ["desk_project_edit", { project: "Acme", add_repositories: ["github.com/acme/web"] }],
    ["desk_project_ensure", { area: "Projects", name: "Beta", repositories: ["github.com/acme/web"] }],
  ] as const

  test.each(CALLS)("of %s says in each language that the links follow", async (name, args) => {
    for (const [language, fact] of [
      ["en", "Links: put in order after it, also in the other projects that it concerns"],
      ["ja", "リンク: このあとで整える（関係するほかのプロジェクトも対象）"],
    ]) {
      const { file } = await desk()
      const { asked, run } = await nativeTool(name, { layout_file: file, toolsets: ["projects"], language })
      await run(args)
      expect(String(asked[0]!.metadata!.message).split("\n")).toContain(fact!)
    }
  })
})

describe("the command line", () => {
  test("is told one pin whatever clones there are", async () => {
    const { file, code, folderOf } = await desk()
    const target = async () => {
      const argv = ["target", TOOL, "--cwd", "/", "--layout-file", file]
      const options = { specs: PACKAGE_TOOLS, profile: PROJECT_PROFILE, env: {} }
      return json(await cli(argv, JSON.stringify({ project: "Acme" }), options))
    }
    const before = await target()
    cloneMeanwhile(code)
    expect(before.resources).toEqual([folderOf()])
    expect(before.pin).toMatch(/^[0-9a-f]{64}$/)
    expect((await target()).pin).toBe(before.pin)
  })
})

describe("an MCP client", () => {
  test("is held to the arguments alone: no form of the tool's own is drawn", async () => {
    const { file } = await desk()
    const forms: unknown[] = []
    const confirm = async (request: unknown) => {
      forms.push(request)
      return false
    }
    const tool = projectLinkTool("init")
    expect(await invoke(tool, {}, { ...context(file), confirm })).toMatchObject({ made_total: 1 })
    expect(forms).toEqual([])
  })
})
