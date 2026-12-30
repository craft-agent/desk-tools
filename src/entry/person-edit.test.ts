import { afterEach, describe, expect, test } from "bun:test"
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { cli, json } from "../cli/testing"
import { matchGrant, measureOf } from "../core/grant/match"
import { removeTemporaryFolders } from "../core/layout/load.testing"
import { ALL, CARD, describeCall, edit, editDesk, HAND, recordText, tool } from "../core/people/edit.testing"
import { context } from "../core/projects/calls.testing"
import { nativeTool } from "./native.testing"
import { PROJECT_PROFILE } from "./profile"
import { PACKAGE_TOOLS } from "./tools"

const TOOL = "desk_person_edit"

afterEach(removeTemporaryFolders)

const OLD_ENTRY = '{"project":"Projects/Acme","since":2020,"roles":["design"],"note":"Decides."}'

const CHANGES = [
  "names",
  '- ["Jane Doe", "Jane"]',
  '+ ["JD", "Jane Doe"]',
  "handles",
  '- github: "janedoe"',
  '- phone: "+1 555 0100"',
  '+ github: "jd"',
  '+ telegram: "@jd"',
  "languages",
  '- ["en", "ja"]',
  '+ ["ja"]',
  "time_zone",
  '- "America/New_York"',
  "notes",
  '- "Writes late."',
  '+ "Answers fast."',
  "projects",
  `- ${OLD_ENTRY}`,
  '+ {"project":"Projects/Acme","since":2020,"roles":["lead"]}',
  '+ {"project":"Projects/Beta"}',
  "self",
  "+ true",
]

const FIELDS = "names, handles, languages, time_zone, notes, projects, self"

async function asked(file: string, args: Record<string, unknown>, options: Record<string, unknown> = {}) {
  const { asked, run } = await nativeTool(TOOL, { layout_file: file, toolsets: ["people"], ...options })
  await run(args)
  return String(asked[0]!.metadata!.message)
}

describe("the question before a person's record is changed", () => {
  test("shows what goes and what comes, names no target and cannot be saved", async () => {
    const { file } = await editDesk()
    const { asked, run } = await nativeTool(TOOL, { layout_file: file, toolsets: ["people"] })
    await run(ALL)
    expect([asked[0]!.action, asked[0]!.resources, asked[0]!.save]).toEqual([TOOL, ["*"], []])
    expect(asked[0]!.metadata!.message).toBe(
      [
        'About to change what is recorded of "jane-doe"',
        "",
        "--- Details ---",
        "",
        "Name: Jane Doe",
        `Fields: ${FIELDS}`,
        "",
        "--- Changes ---",
        "",
        ...CHANGES,
      ].join("\n"),
    )
  })

  test("speaks Japanese", async () => {
    const { file } = await editDesk()
    expect(await asked(file, ALL, { language: "ja" })).toBe(
      [
        '"jane-doe" の記録を変更しようとしています',
        "",
        "--- 詳細 ---",
        "",
        "名前: Jane Doe",
        `変更する項目: ${FIELDS}`,
        "",
        "--- 変更内容 ---",
        "",
        ...CHANGES,
      ].join("\n"),
    )
  })

  test("is not asked where the call cannot run", async () => {
    const { file } = await editDesk()
    const { asked, run } = await nativeTool(TOOL, { layout_file: file, toolsets: ["people"] })
    await expect(run({ person: "jane-doe", languages: ["ja"] })).rejects.toThrow("Name in old_languages what is there.")
    expect(asked).toEqual([])
  })

  test("does not run a call whose record changed after it was asked", async () => {
    const { root, file } = await editDesk()
    const change = () => writeFileSync(join(root, CARD), `${HAND} `)
    const { run } = await nativeTool(TOOL, { layout_file: file, toolsets: ["people"] }, change)
    await expect(run(ALL)).rejects.toThrow("what its approval showed changed before it could run")
    expect(await recordText(root)).toBe(`${HAND} `)
  })

  test("pins what the prompt does not show of the record", async () => {
    const { root, file } = await editDesk()
    const before = await describeCall(file, ALL)
    writeFileSync(join(root, CARD), HAND.replace("keep me", "keep it"))
    const after = await describeCall(file, ALL)
    expect(after.text).toEqual(before.text)
    expect(after.pins?.items).not.toBe(before.pins?.items)
  })
})

/** Every name, handle, language, time zone, note, role and project note that a record holds. */
const heldIn = async (root: string): Promise<string[]> => {
  const {
    names = [],
    handles = {},
    languages = [],
    time_zone,
    notes = [],
    projects = [],
  } = JSON.parse(await recordText(root))
  const parts = projects.flatMap(({ roles = [], note }: { roles?: string[]; note?: string }) => [...roles, note])
  return [...names, ...Object.values(handles).flat(), ...languages, time_zone, ...notes, ...parts].filter(Boolean)
}

describe("an MCP client", () => {
  test.each([
    ALL,
    { person: "jane-doe", remove_names: ["jane"], remove_handles: { github: ["janedoe"] } },
    {
      person: "jane-doe",
      clear: ["languages", "time_zone"],
      old_languages: ["en", "ja"],
      old_time_zone: "America/New_York",
    },
    { person: "jane-doe", remove_notes: ["Short messages.", "Writes late."] },
    { person: "jane-doe", remove_projects: [{ project: "Acme", roles: ["design"], note: "Decides." }] },
  ])("shows in the arguments everything that is lost: %j", async (args) => {
    const { root, file } = await editDesk()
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
  test.each([
    [{ fields: ["names", "notes"] }, { add_names: ["JD"] }, true],
    [{ fields: ["notes"] }, { add_notes: ["A."], add_names: ["JD"] }, false],
    [{ another_person: false }, { add_names: ["Sam"], another_person: true }, false],
  ])("of %j covers %j: %p", async (bounds, args, covered) => {
    const { file } = await editDesk()
    const call = tool.input.strict().parse({ person: "jane-doe", ...args })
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
  const { file } = await editDesk()
  const args = JSON.stringify({ person: "jane-doe", add_names: ["JD"] })
  const run = await cli(["target", TOOL, "--cwd", "/", "--layout-file", file], args, {
    specs: PACKAGE_TOOLS,
    profile: PROJECT_PROFILE,
    env: {},
  })
  expect(json(run).resources).toEqual(["*"])
})
