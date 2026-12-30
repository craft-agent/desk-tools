import { afterEach, describe, expect, test } from "bun:test"
import { mkdir } from "node:fs/promises"
import { join } from "node:path"
import { gitForm } from "../items/read.testing"
import { removeTemporaryFolders } from "../layout/load.testing"
import { namesIn, writesDesk } from "../writes/writes.testing"
import { box, recordOf } from "./read.testing"
import { bring, reasonsBack, refusedBack } from "./restore.testing"

afterEach(removeTemporaryFolders)

/** The reason each record is refused with, as a person who can write into a trash could make them. */
async function refusedRecords(home: string, froms: string[]) {
  const { root, file } = await writesDesk()
  const asked = []
  for (const [index, from] of froms.entries()) {
    const entry = await box(root, home, index + 1, recordOf(from))
    asked.push({ entry, to: `${home}/x` })
  }
  return { file, root, reasons: await reasonsBack(file, asked) }
}

describe("a record that leads where no restore puts anything", () => {
  test("of a project", async () => {
    const froms = [
      "/etc/passwd",
      "../x",
      "../Ledger/drafts/a",
      "drafts/../../Ledger/drafts/a",
      "drafts//a",
      "Projects/Ledger/drafts/a",
      "AGENTS.md",
      "agents.md",
      ".trash/x",
      ".git",
      ".gitignore",
      "docs",
      "docs/.git/config",
      "drafts",
      "drafts/job/.git/hooks/pre-commit",
      "drafts/.GIT",
      "README.md",
      "stray/deeper",
      "docs2/x",
    ]
    const { reasons, root } = await refusedRecords("Projects/Acme", froms)
    expect(reasons).toEqual(froms.map(() => "not_restorable"))
    expect(await namesIn(root, "Projects/Acme")).toEqual([".trash"])
  })

  test("of a project with a free form, which has no stray entries", async () => {
    const { reasons } = await refusedRecords("Projects/Garden", ["notes", "notes/a"])
    expect(reasons).toEqual(["not_restorable", "not_restorable"])
  })

  test("of the inbox", async () => {
    const folders = ["scans/.git/a", "scans/a/.GIT/b", ".git/a"]
    const froms = [".trash", ".trash/x", ".Trash/x", ".trash/a/b", ".git", ...folders, "../x", "scans/a/../b", "/x"]
    const { reasons } = await refusedRecords("inbox", froms)
    expect(reasons).toEqual(froms.map(() => "not_restorable"))
  })

  test("of the root, which leads into the drafts there alone", async () => {
    const froms = ["x", "inbox/a", "Projects/Acme/drafts/a", "Projects/Acme/docs/a", "drafts", ".trash/a", "AGENTS.md"]
    const { root, file } = await writesDesk()
    const asked = []
    for (const [index, from] of froms.entries()) {
      asked.push({ entry: await box(root, "", index + 1, recordOf(from)), to: "drafts/x" })
    }
    expect(await reasonsBack(file, asked)).toEqual(froms.map(() => "not_restorable"))
  })

  test("says nothing of the place it names", async () => {
    const { root, file } = await writesDesk()
    const entry = await box(root, "Projects/Acme", 1, recordOf("AGENTS.md"))
    const error = await refusedBack(file, [{ entry, to: "Projects/Acme/AGENTS.md" }])
    expect(error.message).toBe(
      `"${entry}" has a record that names a place which a restore puts nothing into. A person can take it out of the trash with their own tools.`,
    )
  })
})

describe("what a record of the inbox may bring back", () => {
  test("is no folder that would lie loose and be a source instead", async () => {
    const { root, file } = await writesDesk()
    const entry = await box(root, "inbox", 1, recordOf("plain", { kind: "folder" }), { item: false })
    await mkdir(join(root, entry, "item/plain"))
    expect(await reasonsBack(file, [{ entry, to: "inbox/plain" }])).toEqual(["not_restorable"])
  })

  test("is no .git folder, and a .git file of a source is a name like any other", async () => {
    const { root, file } = await writesDesk()
    const folder = await box(root, "inbox", 1, recordOf("mail/.git", { kind: "folder" }), { item: false })
    await gitForm(root, `${folder}/item/.git`)
    expect(await reasonsBack(file, [{ entry: folder, to: "inbox/mail/.git" }])).toEqual(["not_restorable"])
    const sent = await box(root, "inbox", 2, recordOf("mail/.git"))
    const { restored } = await bring(file, [{ entry: sent, to: "inbox/mail/.git" }])
    expect(restored[0].path).toBe("inbox/mail/.git")
  })
})

describe("the folders that the layout names", () => {
  test("are written as the layout spells them, whatever a record says", async () => {
    const { root, file } = await writesDesk()
    const draft = await box(root, "Projects/Acme", 1, recordOf("Drafts/a"))
    const error = await refusedBack(file, [{ entry: draft, to: "Projects/Acme/Drafts/a" }])
    expect(error.details).toEqual({ reason: "other_place", to: "Projects/Acme/drafts/a" })
    const kept = await box(root, "Projects/Acme", 2, recordOf("DOCS/b"))
    const { restored } = await bring(file, [
      { entry: draft, to: "Projects/Acme/drafts/a" },
      { entry: kept, to: "Projects/Acme/docs/b" },
    ])
    expect(restored.map(({ path }: any) => path)).toEqual(["Projects/Acme/drafts/a", "Projects/Acme/docs/b"])
  })
})
