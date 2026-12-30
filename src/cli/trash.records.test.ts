import { afterEach, expect, test } from "bun:test"
import { writeFile } from "node:fs/promises"
import { join } from "node:path"
import { emptyCommand, INIT_COMMAND, removeTemporaryFolders } from "../core/layout/load.testing"
import { cardDesk } from "../core/projects/known.testing"
import { invoke } from "../core/tool"
import { trashAddTool } from "../core/trash/add"
import { acmeDesk, CARD_TRASH, cardBox, HIDING_WAYS, hidingDesk } from "../core/trash/cards.testing"
import { trash } from "./trash.testing"

afterEach(removeTemporaryFolders)

test.each(HIDING_WAYS)("trash empty says of a record hidden by %s only where something is closed", async (way) => {
  /** The check and then the run, without the root and the line that says where something was left out. */
  async function ran(there: boolean) {
    const { root, file } = await hidingDesk(way, there)
    const argv = ["empty", "--layout-file", file]
    const runs = [await trash([...argv, "--check"]), await trash(argv, { answer: "1" })]
    const text = JSON.stringify(runs).replaceAll(root, "<root>").replaceAll(file, "<layout file>")
    return text.replace(/Closed to this command: [^"]*?as well\.\\n/g, "")
  }
  const full = await ran(true)
  expect(full).toBe(await ran(false))
  expect(full).toContain("Deleted 1 item")
  expect(full).not.toContain("Merger")
})

test("trash empty asks nobody to delete by hand what its settings keep from being named", async () => {
  const { root, file } = await acmeDesk({ closed: true })
  await cardBox(root, 1, "Projects/Vault.json")
  await writeFile(join(root, CARD_TRASH, "stray"), "x")
  const { stdout } = await trash(["empty", "--check", "--layout-file", file])
  expect(stdout).toContain(`Closed to this command: Projects, ${CARD_TRASH}. With --clearance restricted they are`)
  expect(stdout).not.toContain("by hand")
  const all = await trash(["empty", "--check", "--layout-file", file, "--clearance", "restricted"])
  expect(all.stdout).toContain(`${CARD_TRASH}/stray`)
})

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
