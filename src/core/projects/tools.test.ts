import { afterEach, describe, expect, test } from "bun:test"
import { writeFile } from "node:fs/promises"
import { join } from "node:path"
import { draftEnsureTool } from "../drafts/ensure"
import { draftReadTool } from "../drafts/read"
import { inboxMoveTool } from "../filing/move"
import { promoteTool } from "../filing/promote"
import { refusal } from "../layout/desk.testing"
import { emptyCommand, INIT_COMMAND, removeTemporaryFolders } from "../layout/load.testing"
import { layoutReadTool } from "../layout/read"
import { invoke, type ToolSpec } from "../tool"
import { trashAddTool } from "../trash/add"
import { trashReadTool } from "../trash/read"
import { trashRestoreTool } from "../trash/restore"
import { cardDesk } from "./known.testing"

afterEach(removeTemporaryFolders)

const DRAFT = "drafts/20260401-job"

/** Each name of the project that is not its folder's. */
const RECORDED = /AGS|Tool House/i

async function toolDesk() {
  const areas = [{ name: "Projects", form: { kept: ["docs"] } }]
  const folders = [`Projects/Acme/${DRAFT}`, "inbox/mail"]
  const desk = await cardDesk(areas, folders, { "Projects/Acme": { names: ["AGS", "Tool House"] } })
  for (const path of [`Projects/Acme/${DRAFT}/a.txt`, `Projects/Acme/${DRAFT}/b.txt`, "inbox/mail/c.txt"]) {
    await writeFile(join(desk.root, path), "x")
  }
  await writeFile(join(desk.root, "inbox/mail/d.txt"), "x")
  return desk
}

const contextOf = (file: string) => ({ cwd: "/", options: { layout_file: file } })

const call = (tool: ToolSpec, args: Record<string, unknown>, file: string): Promise<Record<string, any>> =>
  invoke(tool, args, contextOf(file))

/** What a call shows before it runs, what a grant would measure and what it returns, none of them with a recorded name. */
async function shownRunAndMeasured(tool: ToolSpec, args: Record<string, unknown>, file: string) {
  const prompt = tool.describe && (await tool.describe(args, contextOf(file)))
  const measured = tool.measure && (await tool.measure(args, contextOf(file)))
  const result = await call(tool, args, file)
  const { root, ...told } = result
  expect(JSON.stringify([prompt, measured, told])).not.toMatch(RECORDED)
  return { prompt: JSON.stringify(prompt), measured, result }
}

describe("a tool that takes a project takes a name of its record", () => {
  test("to open a draft, whose prompt and result name the folder", async () => {
    const { root, file } = await toolDesk()
    const tool = draftEnsureTool(INIT_COMMAND)
    const args = { name: "job", project: "tool  house" }
    expect(await tool.targets!(args, contextOf(file))).toEqual([join(root, "Projects/Acme/drafts")])
    const { prompt, result } = await shownRunAndMeasured(tool, args, file)
    expect([result.project, result.path]).toEqual(["Projects/Acme", `Projects/Acme/${DRAFT}`])
    expect(prompt).toContain("Projects/Acme")
  })

  test("to list drafts and the trash, and to view and check the layout", async () => {
    const { file } = await toolDesk()
    const project = "AGS"
    const drafts = await call(draftReadTool(INIT_COMMAND), { method: "list", project }, file)
    expect(drafts.drafts.map((draft: any) => draft.project)).toEqual(["Projects/Acme"])
    const view = await call(layoutReadTool(INIT_COMMAND), { method: "view", project }, file)
    expect(view.areas[0].projects.map((found: any) => found.path)).toEqual(["Projects/Acme"])
    const check = await call(layoutReadTool(INIT_COMMAND), { method: "check", project }, file)
    expect(check.projects_total).toBe(1)
    const trash = await call(trashReadTool(INIT_COMMAND, emptyCommand), { method: "list", project }, file)
    expect(trash.entries).toEqual([])
    expect(JSON.stringify([drafts, view.areas, check.places, trash])).not.toMatch(RECORDED)
  })

  test("in the paths of a discard and of the restore that undoes it", async () => {
    const { file } = await toolDesk()
    const paths = [`Projects/AGS/${DRAFT}/a.txt`]
    const discarded = await shownRunAndMeasured(trashAddTool(INIT_COMMAND, emptyCommand), { paths }, file)
    const [{ path, entry }] = discarded.result.discarded
    expect([path, discarded.measured!.from]).toEqual([`Projects/Acme/${DRAFT}/a.txt`, [`Projects/Acme/${DRAFT}/a.txt`]])
    expect(discarded.prompt).toContain(`Projects/Acme/${DRAFT}/`)

    const given = entry.replace("Projects/Acme", "Projects/AGS")
    const to = `Projects/Tool House/${DRAFT}/a.txt`
    const items = [{ entry: given, to }]
    const back = await shownRunAndMeasured(trashRestoreTool(INIT_COMMAND), { items }, file)
    expect([back.measured!.from, back.measured!.to]).toEqual([[entry], [path]])
    expect(back.result.restored.map((item: any) => [item.path, item.entry])).toEqual([[path, entry]])
  })

  test("in the paths of a promotion, whose items go into one project", async () => {
    const { file } = await toolDesk()
    const items = [
      { from: `Projects/AGS/${DRAFT}/a.txt`, to: "Projects/Tool House/docs/a.txt" },
      { from: `Projects/Acme/${DRAFT}/b.txt`, to: "Projects/Acme/docs/b.txt" },
    ]
    const { prompt, measured, result } = await shownRunAndMeasured(promoteTool(INIT_COMMAND), { items }, file)
    expect(result.project).toBe("Projects/Acme")
    expect(measured!.to).toEqual(["Projects/Acme/docs/a.txt", "Projects/Acme/docs/b.txt"])
    expect(result.promoted.map((item: any) => item.path)).toEqual(measured!.to as string[])
    expect(prompt).toContain("docs/a.txt")
  })

  test("in the paths of a move out of the inbox, into one draft", async () => {
    const { file } = await toolDesk()
    const items = [
      { from: "inbox/mail/c.txt", to: `Projects/AGS/${DRAFT}/c.txt` },
      { from: "inbox/mail/d.txt", to: `Projects/Acme/${DRAFT}/d.txt` },
    ]
    const { result, measured } = await shownRunAndMeasured(inboxMoveTool(INIT_COMMAND), { items }, file)
    expect(result.destination).toBe(`Projects/Acme/${DRAFT}`)
    expect(measured!.to).toEqual([`Projects/Acme/${DRAFT}/c.txt`, `Projects/Acme/${DRAFT}/d.txt`])
  })

  test("so that two ways to say one destination are one", async () => {
    const { file } = await toolDesk()
    const items = [
      { from: "inbox/mail/c.txt", to: "Projects/AGS/docs/c.txt" },
      { from: "inbox/mail/d.txt", to: "Projects/Acme/docs/c.txt" },
    ]
    const told = await refusal(call(inboxMoveTool(INIT_COMMAND), { items }, file))
    expect(told.details).toMatchObject({ reason: "overlap" })
    expect(told.message).toContain('would both lie at "Projects/Acme/docs/c.txt"')
  })
})
