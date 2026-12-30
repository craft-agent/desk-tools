import { afterEach, expect, test } from "bun:test"
import { writeFile } from "node:fs/promises"
import { join } from "node:path"
import { emptyCommand, INIT_COMMAND, removeTemporaryFolders } from "../core/layout/load.testing"
import { cardDesk } from "../core/projects/known.testing"
import { invoke } from "../core/tool"
import { trashAddTool } from "../core/trash/add"
import { trash } from "./trash.testing"

afterEach(removeTemporaryFolders)

test("trash empty takes a name that a record gives its project, and shows the folder's", async () => {
  const records = { "Projects/Acme": { names: ["AGS"] } }
  const { root, file } = await cardDesk([{ name: "Projects" }], ["Projects/Acme/drafts/job"], records)
  await writeFile(join(root, "Projects/Acme/drafts/job/a.txt"), "x")
  const context = { cwd: "/", options: { layout_file: file } }
  await invoke(trashAddTool(INIT_COMMAND, emptyCommand), { paths: ["Projects/Acme/drafts/job/a.txt"] }, context)
  const show = (project: string) => trash(["empty", "--check", "--layout-file", file, "--project", project])
  const byRecord = await show("AGS")
  expect(byRecord.code).toBe(0)
  expect(byRecord.stdout).toContain("Projects/Acme")
  expect(byRecord.stdout).not.toContain("AGS")
  expect(byRecord).toEqual(await show("Acme"))
})
