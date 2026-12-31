import { afterEach, describe, expect, test } from "bun:test"
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { cli, json } from "../cli/testing"
import { matchGrant, measureOf } from "../core/grant/match"
import { removeTemporaryFolders } from "../core/layout/load.testing"
import { ensureDesk, records, recordText, tool } from "../core/people/ensure.testing"
import { ROLODEX } from "../core/people/read.testing"
import { context } from "../core/projects/calls.testing"
import { nativeTool } from "./native.testing"
import { PROJECT_PROFILE } from "./profile"
import { PACKAGE_TOOLS } from "./tools"

const TOOL = "desk_person_ensure"

afterEach(removeTemporaryFolders)

const ARGS = {
  person: "jane-doe",
  names: ["Jane Doe", "Jane"],
  handles: { github: ["janedoe"] },
  projects: [{ project: "Acme", roles: ["design"] }],
  another_person: true,
}

const RECORD = [
  "{",
  '  "version": 1,',
  '  "names": [',
  '    "Jane Doe",',
  '    "Jane"',
  "  ],",
  '  "handles": {',
  '    "github": [',
  '      "janedoe"',
  "    ]",
  "  },",
  '  "projects": [',
  "    {",
  '      "project": "Projects/Acme",',
  '      "roles": [',
  '        "design"',
  "      ]",
  "    }",
  "  ]",
  "}",
  "",
]

const OTHERS = { "jane-roe": { names: ["Jane"] } }

async function asked(file: string, args: Record<string, unknown>, options: Record<string, unknown> = {}) {
  const { asked, run } = await nativeTool(TOOL, { layout_file: file, toolsets: ["people"], ...options })
  await run(args)
  return String(asked[0]!.metadata!.message)
}

describe("the question before a person is recorded", () => {
  test("shows the record that is written, names no target and cannot be saved", async () => {
    const { file } = await ensureDesk(OTHERS)
    const { asked, run } = await nativeTool(TOOL, { layout_file: file, toolsets: ["people"] })
    await run(ARGS)
    expect([asked[0]!.action, asked[0]!.resources, asked[0]!.save]).toEqual([TOOL, ["*"], []])
    expect(asked[0]!.metadata!.message).toBe(
      [
        'About to record "jane-doe"',
        "",
        "--- Details ---",
        "",
        "Name: Jane Doe",
        "Same name or handle: jane-roe",
        "",
        "--- Record ---",
        "",
        ...RECORD,
      ].join("\n"),
    )
  })

  test("speaks Japanese", async () => {
    const { file } = await ensureDesk({ ...OTHERS, wart: '{"version":1' })
    expect(await asked(file, ARGS, { language: "ja" })).toBe(
      [
        '"jane-doe" の記録を作成しようとしています',
        "",
        "--- 詳細 ---",
        "",
        "名前: Jane Doe",
        "名前や連絡先が同じ人: jane-roe",
        `読めない記録: ${ROLODEX}/wart.json`,
        "",
        "--- 記録 ---",
        "",
        ...RECORD,
      ].join("\n"),
    )
  })

  test.each([
    ["en", '"jane-doe" is recorded already'],
    ["ja", '"jane-doe" はすでに記録されています'],
  ])("says in %s that nothing is missing", async (language, headline) => {
    const { file } = await ensureDesk({ "jane-doe": { names: ["Jane Doe"] } })
    const message = await asked(file, { person: "jane-doe", names: ["Jane Doe"] }, { language })
    expect(message.split("\n")[0]).toBe(headline)
    expect(message).not.toContain("version")
  })

  test("is not asked where the call cannot run", async () => {
    const { file } = await ensureDesk(OTHERS)
    const { asked, run } = await nativeTool(TOOL, { layout_file: file, toolsets: ["people"] })
    await expect(run({ person: "j", names: ["Jane"] })).rejects.toThrow("is a name of jane-roe already.")
    expect(asked).toEqual([])
  })

  test("does not run a call where the record was written after it was asked", async () => {
    const { root, file } = await ensureDesk()
    const other = () => writeFileSync(join(root, ROLODEX, "jane-doe.json"), '{"version":1,"names":["Jane"]}')
    const { run } = await nativeTool(TOOL, { layout_file: file, toolsets: ["people"] }, other)
    await expect(run(ARGS)).rejects.toThrow()
    expect(await recordText(root, "jane-doe")).toBe('{"version":1,"names":["Jane"]}')
  })
})

describe("an MCP client", () => {
  test("shows in the arguments everything that is written", async () => {
    const { root, file } = await ensureDesk()
    const { run } = await nativeTool(TOOL, { layout_file: file, toolsets: ["people"] })
    await run(ARGS)
    const written = JSON.parse(await recordText(root, "jane-doe"))
    const values = [...written.names, ...written.handles.github, ...written.projects[0].roles]
    expect(values.filter((value) => !JSON.stringify(ARGS).includes(JSON.stringify(value)))).toEqual([])
  })
})

describe("a grant", () => {
  test.each([
    [{ people: 1, another_person: false }, {}, true],
    [{ another_person: false }, { another_person: true }, false],
    [{ another_person: true }, { another_person: true }, true],
  ])("of %j covers %j: %p", async (bounds, args, covered) => {
    const { file } = await ensureDesk()
    const call = tool.input.strict().parse({ person: "lee", names: ["Lee"], ...args })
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
        measure: measureOf(tool.bounds!, await tool.measure!(call, context(file))),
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
  const { root, file } = await ensureDesk()
  const args = JSON.stringify({ person: "lee", names: ["Lee"] })
  const run = await cli(["target", TOOL, "--cwd", "/", "--layout-file", file], args, {
    specs: PACKAGE_TOOLS,
    profile: PROJECT_PROFILE,
    env: {},
  })
  expect(json(run).resources).toEqual(["*"])
  expect(await records(root)).toEqual({})
})
