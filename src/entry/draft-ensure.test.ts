import { afterEach, describe, expect, setSystemTime, test } from "bun:test"
import { existsSync } from "node:fs"
import { join } from "node:path"
import { cli, json } from "../cli/testing"
import { draftFolderName, localDay } from "../core/drafts/name"
import { deskOf, removeTemporaryFolders } from "../core/layout/load.testing"
import { nativeTool } from "./native.testing"
import { PROJECT_PROFILE } from "./profile"
import { PACKAGE_TOOLS } from "./tools"

const TOOL = "desk_draft_ensure"
const ARGS = { name: "job", project: "Acme" }

afterEach(async () => {
  setSystemTime()
  await removeTemporaryFolders()
})

async function desk() {
  const { root, file } = await deskOf([{ name: "Projects" }], ["Projects/Acme"])
  const folder = draftFolderName(localDay(new Date()), ARGS.name)
  return { file, folder, drafts: join(root, "Projects", "Acme", "drafts") }
}

describe("the question before a draft is opened", () => {
  test("asks with the drafts folder as what is written to, and can be saved for it", async () => {
    const { file, folder, drafts } = await desk()
    const { asked, run } = await nativeTool(TOOL, { layout_file: file })
    const output = await run(ARGS)
    expect(asked).toHaveLength(1)
    expect([asked[0]!.action, asked[0]!.resources, asked[0]!.save]).toEqual([TOOL, [drafts], [drafts]])
    expect(asked[0]!.metadata!.message).toBe(
      [
        `About to open the draft "${folder}"`,
        "",
        "--- Details ---",
        "",
        `Target: ${drafts}`,
        "Project: Projects/Acme",
        "Makes: a new folder",
      ].join("\n"),
    )
    expect(output).toMatchObject({ created: true })
  })

  test("speaks the language that is set", async () => {
    const { file, folder } = await desk()
    const { asked, run } = await nativeTool(TOOL, { layout_file: file, language: "ja" })
    await run(ARGS)
    const message = String(asked[0]!.metadata!.message)
    expect(message).toStartWith(`下書き "${folder}" を開こうとしています`)
    expect(message).toContain("プロジェクト: Projects/Acme")
    expect(message).toContain("作成: 新しいフォルダ")
  })

  test("does not run a call asked about before midnight, and makes the new day's folder on the next", async () => {
    const { file, drafts } = await desk()
    setSystemTime(new Date(2026, 4, 10, 23, 59))
    const { asked, run } = await nativeTool(TOOL, { layout_file: file }, () =>
      setSystemTime(new Date(2026, 4, 11, 0, 1)),
    )
    await expect(run(ARGS)).rejects.toThrow("what its approval showed changed before it could run")
    expect(existsSync(drafts)).toBe(false)
    expect(await run(ARGS)).toMatchObject({ path: "Projects/Acme/drafts/20260511-job", created: true })
    expect(asked.map(({ metadata }) => String(metadata!.message).split("\n")[0])).toEqual([
      'About to open the draft "20260510-job"',
      'About to open the draft "20260511-job"',
    ])
  })

  test("gives the command line's caller the same target", async () => {
    const { file, drafts } = await desk()
    const run = await cli(["target", TOOL, "--cwd", "/", "--layout-file", file], JSON.stringify(ARGS), {
      specs: PACKAGE_TOOLS,
      profile: PROJECT_PROFILE,
      env: {},
    })
    expect(json(run).resources).toEqual([drafts])
  })
})
