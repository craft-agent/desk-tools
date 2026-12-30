import { afterEach, describe, expect, test } from "bun:test"
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { cli, json } from "../cli/testing"
import { matchGrant, measureOf } from "../core/grant/match"
import { removeTemporaryFolders } from "../core/layout/load.testing"
import { context } from "../core/projects/calls.testing"
import {
  CARD,
  describeCall,
  edit,
  editDesk,
  HAND,
  recordText,
  SHOP,
  STATUS_PAGE,
  tool,
} from "../core/projects/edit.testing"
import { cardDesk } from "../core/projects/known.testing"
import { nativeTool } from "./native.testing"
import { PROJECT_PROFILE } from "./profile"
import { PACKAGE_TOOLS } from "./tools"

const TOOL = "desk_project_edit"

afterEach(removeTemporaryFolders)

const NEW_LINK = "https://docs.acme.example/"

const ARGS = {
  project: "Acme",
  main_name: "Ledger",
  summary: "The shop and the workshop of Acme.",
  old_summary: "The shop of Acme.",
  status: "ended",
  clear: ["organization"],
  old_organization: "Acme Holdings",
  add_links: [{ url: NEW_LINK }],
  remove_links: [SHOP],
}

const CHANGES = [
  "names",
  '- ["Acme Garden Shop", "AGS"]',
  '+ ["Ledger", "Acme Garden Shop", "AGS"]',
  "summary",
  '- "The shop of Acme."',
  '+ "The shop and the workshop of Acme."',
  "status",
  '+ "ended"',
  "organization",
  '- "Acme Holdings"',
  "links",
  `- {"label":"main","url":"${SHOP}","title":"The shop"}`,
  `+ {"url":"${NEW_LINK}"}`,
]

const ENGLISH = [
  'About to change the record of "Projects/Acme"',
  "",
  "--- Details ---",
  "",
  "Name: Acme Garden Shop",
  "Fields: names, summary, status, organization, links",
  "Audience: private",
  "",
  "--- Changes ---",
  "",
  ...CHANGES,
]

async function asked(file: string, args: Record<string, unknown>, options: Record<string, unknown> = {}) {
  const { asked, run } = await nativeTool(TOOL, { layout_file: file, toolsets: ["projects"], ...options })
  await run(args)
  return String(asked[0]!.metadata!.message)
}

describe("the question before a record is changed", () => {
  test("shows what goes and what comes, names no target and cannot be saved", async () => {
    const { file } = await editDesk()
    const { asked, run } = await nativeTool(TOOL, { layout_file: file, toolsets: ["projects"] })
    await run(ARGS)
    expect([asked[0]!.action, asked[0]!.resources, asked[0]!.save]).toEqual([TOOL, ["*"], []])
    expect(asked[0]!.metadata!.message).toBe(ENGLISH.join("\n"))
  })

  test("speaks Japanese", async () => {
    const { file } = await editDesk()
    expect(await asked(file, ARGS, { language: "ja" })).toBe(
      [
        'プロジェクト "Projects/Acme" の記録を変更しようとしています',
        "",
        "--- 詳細 ---",
        "",
        "名前: Acme Garden Shop",
        "変更する項目: names, summary, status, organization, links",
        "公開範囲: private",
        "",
        "--- 変更内容 ---",
        "",
        ...CHANGES,
      ].join("\n"),
    )
  })

  test("shows a number of a removed link as the file spells it", async () => {
    const { file } = await editDesk(`{"version":1,"links":[{"url":"${SHOP}","since":2024.0}]}`)
    const message = await asked(file, { project: "Acme", remove_links: [SHOP] })
    expect(message).toContain(`- {"url":"${SHOP}","since":2024.0}`)
    expect(message).not.toContain("Name:")
  })

  test.each([
    ["en", "Shared with: Projects/Beta"],
    ["ja", "同じ名前・リポジトリのプロジェクト: Projects/Beta"],
  ])("names in %s the projects that have a name of it, where the call says so", async (language, fact) => {
    const { file } = await editDesk()
    const args = { project: "Acme", add_names: ["Shed"], shared_name: true }
    expect(await asked(file, args, { language })).toContain(fact)
  })

  test.each([
    ["en", "Fields: repositories", "Shared with: Projects/Beta", "--- Changes ---"],
    ["ja", "変更する項目: repositories", "同じ名前・リポジトリのプロジェクト: Projects/Beta", "--- 変更内容 ---"],
  ])("shows in %s the addresses that go and that come", async (language, fields, shared, heading) => {
    const { file } = await cardDesk([{ name: "Projects" }], ["Projects/Acme", "Projects/Beta"], {
      "Projects/Acme": { repositories: ["https://jane:hunter2@github.com/acme/old.git"] },
      "Projects/Beta": { repositories: ["github.com/acme/shop"] },
    })
    const args = {
      project: "Acme",
      add_repositories: ["https://jane:hunter2@GitHub.com/acme/shop.git"],
      remove_repositories: ["github.com/acme/old"],
    }
    const message = await asked(file, args, { language })
    expect(message).toContain(`${fields}\n`)
    expect(message).toContain(shared)
    expect(message).toContain(`${heading}\n\nrepositories\n- "github.com/acme/old"\n+ "github.com/acme/shop"`)
    expect(message).not.toMatch(/jane|hunter2/)
  })

  test("is not asked where the call cannot run", async () => {
    const { file } = await editDesk()
    const { asked, run } = await nativeTool(TOOL, { layout_file: file, toolsets: ["projects"] })
    await expect(run({ project: "Acme", summary: "New." })).rejects.toThrow("Name in old_summary what is there.")
    expect(asked).toEqual([])
  })

  test("does not run a call whose record changed after it was asked", async () => {
    const { root, file } = await editDesk()
    const change = () => writeFileSync(join(root, CARD), `${HAND} `)
    const { run } = await nativeTool(TOOL, { layout_file: file, toolsets: ["projects"] }, change)
    await expect(run(ARGS)).rejects.toThrow("what its approval showed changed before it could run")
    expect(await recordText(root)).toBe(`${HAND} `)
  })

  test("pins what the prompt does not show of the record", async () => {
    const { root, file } = await editDesk()
    const before = await describeCall(file, ARGS)
    writeFileSync(join(root, CARD), HAND.replace("keep me", "keep it"))
    const after = await describeCall(file, ARGS)
    expect(after.text).toEqual(before.text)
    expect(after.pins?.items).not.toBe(before.pins?.items)
  })
})

/** Every name, summary, organization and address that a record holds. */
const heldIn = async (root: string): Promise<string[]> => {
  const { names = [], summary, organization, links = [], repositories = [] } = JSON.parse(await recordText(root))
  const urls = links.map(({ url }: { url: string }) => url)
  return [...names, summary, organization, ...urls, ...repositories].filter(Boolean)
}

describe("an MCP client", () => {
  test.each([
    ARGS,
    { project: "Acme", remove_names: ["ags", "Acme Garden Shop"], remove_links: [SHOP, STATUS_PAGE] },
    { project: "Acme", clear: ["summary"], old_summary: "The shop of Acme." },
    { project: "Acme", organization: "Beta Club", old_organization: "Acme Holdings" },
    { project: "Acme", remove_repositories: ["!github.com/acme/old"] },
  ])("shows in the arguments everything that is lost: %j", async (args) => {
    const { root, file } = await editDesk(
      "remove_repositories" in args ? { version: 1, repositories: ["!github.com/acme/old"] } : HAND,
    )
    const before = await heldIn(root)
    await edit(file, args)
    const after = await heldIn(root)
    const shown = JSON.stringify(args).toLowerCase()
    const lost = before.filter((value) => !after.includes(value))
    expect(lost.length).toBeGreaterThan(0)
    expect(lost.filter((value) => !shown.includes(JSON.stringify(value).toLowerCase()))).toEqual([])
  })
})

describe("a grant", () => {
  const measured = async (file: string, args: Record<string, unknown>) =>
    tool.measure!(tool.input.strict().parse(args), context(file))

  test("sees the project's path as the desk spells it, and the fields that change", async () => {
    const { file } = await editDesk()
    expect(await measured(file, { project: "ags", summary: "The shop of Acme.", status: "ended" })).toEqual({
      projects: ["Projects/Acme"],
      shared_name: false,
      fields: ["status"],
    })
  })

  test.each([
    [{ projects: ["Projects"], shared_name: false, fields: ["names", "status"] }, { add_names: ["Yard"] }, true],
    [{ projects: ["Projects/Beta"] }, { status: "ended" }, false],
    [{ fields: ["status"] }, { status: "ended", add_names: ["Yard"] }, false],
    [{ fields: ["repositories"] }, { add_repositories: ["github.com/acme"] }, true],
    [{ fields: ["links"] }, { add_repositories: ["github.com/acme"] }, false],
    [{ shared_name: false }, { add_names: ["Shed"], shared_name: true }, false],
  ])("of %j covers %j: %p", async (bounds, args, covered) => {
    const { file } = await editDesk()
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
      call: {
        tool: TOOL,
        targets: ["*"],
        measure: measureOf(tool.bounds!, await measured(file, { project: "Acme", ...args })),
      },
      bounds: tool.bounds,
      grants: [grant],
      now: new Date("2026-06-01T12:00:00Z"),
      used: () => 0,
    })
    expect(matched.covered).toBe(covered)
  })
})

test("the command line gives it no target that could be saved", async () => {
  const { file } = await cardDesk([{ name: "Projects" }], ["Projects/Acme"], { "Projects/Acme": {} })
  const args = JSON.stringify({ project: "Acme", status: "ended" })
  const run = await cli(["target", TOOL, "--cwd", "/", "--layout-file", file], args, {
    specs: PACKAGE_TOOLS,
    profile: PROJECT_PROFILE,
    env: {},
  })
  expect(json(run).resources).toEqual(["*"])
})
