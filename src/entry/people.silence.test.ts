import { afterEach, describe, expect, test } from "bun:test"
import { readdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { deskOf, removeTemporaryFolders, temporaryFolder } from "../core/layout/load.testing"
import { isBoxName } from "../core/moves/box"
import { putPerson, ROLODEX } from "../core/people/read.testing"
import { putCard } from "../core/projects/known.testing"
import { invoke, type ToolContext, type ToolSpec } from "../core/tool"
import { ALL_TOOLS } from "../tools"

afterEach(removeTemporaryFolders)

const RECORD = "quillfeather"
const RECORD_PATH = `${ROLODEX}/${RECORD}.json`
const NAME = "Jane Quillfeather"
const HANDLE = "quillcode77"
const NUMBER = "+1 555 0142"

const BOX_NAMES = /\d{8}T\d{6}[0-9A-Za-z-]*/g

/** Words that stand in the records of people and nowhere else on the desk. */
const RECORDED = ["quill", "0142", "zanzibar", "gondolier", "wartsby", "brokenwort", "pellucid", ROLODEX]

type Results = Record<string, any>
type Call = {
  tool: string
  args: Record<string, unknown> | ((results: Results) => Record<string, unknown>)
  /** Under which a later call finds the result, and says that this one is to succeed. */
  as?: string
}

/** Every method of every tool outside `people`; a test holds the list against the tools. */
const CALLS: Call[] = [
  { tool: "desk_layout_read", args: { method: "view" }, as: "view" },
  { tool: "desk_layout_read", args: { method: "view", project: NAME } },
  { tool: "desk_layout_read", args: { method: "check" }, as: "check" },
  { tool: "desk_layout_read", args: { method: "check", project: HANDLE } },
  { tool: "desk_project_read", args: { method: "list" }, as: "projects" },
  { tool: "desk_project_read", args: { method: "list", organization: NAME } },
  { tool: "desk_project_read", args: { method: "view", project: "Acme" }, as: "acme" },
  { tool: "desk_project_read", args: { method: "view", project: NAME } },
  { tool: "desk_project_ensure", args: { area: "Projects", name: "Beta", names: [NAME, HANDLE] }, as: "made" },
  { tool: "desk_project_ensure", args: { area: ROLODEX, name: RECORD } },
  { tool: "desk_project_edit", args: { project: "Acme", add_names: [RECORD] }, as: "edited" },
  { tool: "desk_project_edit", args: { project: RECORD_PATH, status: "ended" } },
  { tool: "desk_project_link", args: {}, as: "linked" },
  { tool: "desk_project_link", args: { project: NAME } },
  { tool: "desk_project_link", args: { project: RECORD_PATH } },
  { tool: "desk_draft_ensure", args: { name: "notes", project: "Acme" }, as: "opened" },
  { tool: "desk_draft_ensure", args: { name: "notes", project: HANDLE } },
  { tool: "desk_draft_ensure", args: { name: NAME, no_project: true } },
  { tool: "desk_draft_read", args: { method: "list" }, as: "drafts" },
  { tool: "desk_draft_read", args: { method: "list", project: NAME } },
  { tool: "desk_draft_read", args: { method: "view", path: "Projects/Acme/drafts/20260101-job" }, as: "draft" },
  { tool: "desk_draft_read", args: { method: "view", path: RECORD_PATH } },
  { tool: "desk_draft_read", args: { method: "view", path: ROLODEX } },
  { tool: "desk_inbox_read", args: { method: "list" }, as: "inbox" },
  { tool: "desk_inbox_read", args: { method: "list", source: ROLODEX } },
  { tool: "desk_inbox_read", args: { method: "view", path: "inbox/letter.txt" }, as: "item" },
  { tool: "desk_inbox_read", args: { method: "view", path: RECORD_PATH } },
  { tool: "desk_draft_promote", args: { items: [{ from: RECORD_PATH, to: "Projects/Acme/docs/a.json" }] } },
  {
    tool: "desk_draft_promote",
    args: { items: [{ from: "Projects/Acme/drafts/20260101-job/a.txt", to: RECORD_PATH }] },
  },
  {
    tool: "desk_draft_promote",
    args: { items: [{ from: "Projects/Acme/drafts/20260101-job/a.txt", to: "Projects/Acme/docs/a.txt" }] },
    as: "promoted",
  },
  { tool: "desk_inbox_move", args: { items: [{ from: RECORD_PATH, to: "Projects/Acme/docs/b.json" }] } },
  { tool: "desk_inbox_move", args: { items: [{ from: "inbox/letter.txt", to: `${ROLODEX}/letter.txt` }] } },
  {
    tool: "desk_inbox_move",
    args: { items: [{ from: "inbox/letter.txt", to: "Projects/Acme/docs/letter.txt" }] },
    as: "moved",
  },
  { tool: "desk_trash_add", args: { paths: [RECORD_PATH] } },
  { tool: "desk_trash_add", args: { paths: [ROLODEX] } },
  { tool: "desk_trash_add", args: { paths: ["Projects/Acme/drafts/20260101-job/b.txt"] }, as: "discarded" },
  { tool: "desk_trash_read", args: { method: "list" }, as: "trash" },
  { tool: "desk_trash_read", args: { method: "list", project: NAME } },
  { tool: "desk_trash_restore", args: { items: [{ entry: `${ROLODEX}/.trash/x`, to: RECORD_PATH }] } },
  {
    tool: "desk_trash_restore",
    args: ({ trash }) => ({ items: [{ entry: trash.entries[0].entry, to: RECORD_PATH }] }),
  },
  { tool: "desk_trash_restore", args: ({ version }) => ({ items: [{ entry: version, to: RECORD_PATH }] }) },
  {
    tool: "desk_trash_restore",
    args: ({ trash }) => ({ items: [{ entry: trash.entries[0].entry, to: trash.entries[0].from }] }),
    as: "restored",
  },
]

const specs = new Map(ALL_TOOLS.map((spec) => [spec.id, spec]))

function methodsOf(spec: ToolSpec): string[] {
  const method = spec.input.shape.method as { options: string[] } | undefined
  return method?.options ?? [""]
}

async function desk(withPeople: boolean) {
  const areas = [{ name: "Projects" }, { name: "Vault", audience: "restricted" }]
  const folders = ["Projects/Acme/docs", "Vault/Key", "Projects/Acme/drafts/20260101-job", "inbox"]
  const changes = {
    form: { kept: ["docs"] },
    records: { folder: "cards" },
    clones: [await temporaryFolder()],
    clone_links: { folder: "repos" },
    ...(withPeople && { people: { folder: ROLODEX } }),
  }
  const made = await deskOf(areas, folders, changes)
  await putCard(made.root, "Projects/Acme.json", { names: ["Acme Garden Shop"] })
  for (const path of [
    "Projects/Acme/drafts/20260101-job/a.txt",
    "Projects/Acme/drafts/20260101-job/b.txt",
    "inbox/letter.txt",
  ]) {
    await writeFile(join(made.root, path), "text\n")
  }
  if (!withPeople) return made
  await putPerson(made.root, `${RECORD}.json`, {
    names: [NAME],
    handles: { github: [HANDLE], phone: [NUMBER], email: ["jane@quill.example"] },
    notes: ["Prefers zanzibar mornings."],
    projects: [{ project: "Projects/Acme", roles: ["gondolier"] }],
  })
  await putPerson(made.root, "wartsby.json", '{"version": 1, "names": "brokenwort"')
  await putPerson(made.root, "pellucid.txt", "pellucid")
  // Leaves the version before in the trash of these records.
  const change = { person: RECORD, add_notes: ["Writes from zanzibar."] }
  await invoke(specs.get("desk_person_edit")!, change, { cwd: "/", options: { layout_file: made.file } })
  return made
}

/** What one call says to whoever makes it and to whoever approves it, with its own arguments. */
async function said(call: Call, { root, file }: { root: string; file: string }, results: Results) {
  const spec = specs.get(call.tool)!
  const args = typeof call.args === "function" ? call.args(results) : call.args
  const prompts: unknown[] = []
  const ctx: ToolContext = {
    cwd: "/",
    options: { layout_file: file },
    confirm: async (request) => prompts.push(request) > 0,
  }
  const heard = async (step: () => unknown) => {
    try {
      return await step()
    } catch (error) {
      const { code, message, details } = error as { code: string; message: string; details: unknown }
      return { code, message, details }
    }
  }
  const parsed = spec.input.safeParse(args)
  const before = parsed.success && {
    targets: await heard(() => spec.targets?.(parsed.data, ctx)),
    described: await heard(() => spec.describe?.(parsed.data, ctx)),
  }
  const result: any = await heard(() => invoke(spec, args, ctx))
  if (call.as) results[call.as] = result
  const text = JSON.stringify({ before, result, prompts })
    .replaceAll(root, "<desk>")
    .replaceAll(file, "<layout>")
    .replace(/\d{4}-\d\d-\d\dT[\d:.]+(Z|[+-]\d\d:\d\d)/g, "<time>")
    .replace(BOX_NAMES, "<box>")
    // A pin holds the numbers and times of files, which no two desks share.
    .replace(/[0-9a-f]{64}/g, "<pin>")
  return { args, result, text }
}

/** The entry of the version in the trash of the records of people, or one of that form where there are none. */
async function versionIn(root: string, withPeople: boolean): Promise<string> {
  const trash = `${ROLODEX}/.trash`
  const names = withPeople ? await readdir(join(root, trash)) : ["20260101T000000-abcdef"]
  return `${trash}/${names.find(isBoxName)!}`
}

async function session(withPeople: boolean) {
  const made = await desk(withPeople)
  const results: Results = { version: await versionIn(made.root, withPeople) }
  const answers = []
  for (const call of CALLS) answers.push({ call, ...(await said(call, made, results)) })
  return answers
}

/** The words of a call as an answer can quote them back: in lower case, also as the name a refusal suggests. */
function quoted(value: unknown): string[] {
  if (typeof value !== "string") return Object.values(value ?? {}).flatMap(quoted)
  const word = value.replace(BOX_NAMES, "<box>").toLowerCase()
  return [word, word.replaceAll(" ", "-")]
}

describe("a desk with records of people", () => {
  test("has a call here for every method of every tool that is not of the people", () => {
    const others = ALL_TOOLS.filter((spec) => spec.toolset !== "people")
    const wanted = others.flatMap((spec) => methodsOf(spec).map((method) => `${spec.id} ${method}`))
    const called = CALLS.map(({ tool, args }) => {
      const method = typeof args === "function" ? undefined : args.method
      return `${tool} ${method ?? ""}`
    })
    expect(new Set(called)).toEqual(new Set(wanted))
  })

  test("is answered by every other tool word for word as a desk without them", async () => {
    const without = await session(false)
    const answers = await session(true)
    for (const [at, { call, args, result, text }] of answers.entries()) {
      const name = `${at} ${call.tool} ${JSON.stringify(args)}`
      if (call.as) expect([name, result.code, result.errors]).toEqual([name, undefined, undefined])
      expect([name, text]).toEqual([name, without[at]!.text])
      const own = quoted(args).reduce((rest, word) => rest.replaceAll(word, ""), text.toLowerCase())
      expect([name, RECORDED.filter((word) => own.includes(word))]).toEqual([name, []])
    }
  })
})
