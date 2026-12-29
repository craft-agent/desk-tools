import { afterEach, describe, expect, test } from "bun:test"
import { symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { put, withEntryLimit } from "../drafts/read.testing"
import { foldsCase, removeTemporaryFolders } from "../layout/load.testing"
import { inboxDesk, LETTER, LOOSE, PHOTOS, threeItems, view } from "./read.testing"

afterEach(removeTemporaryFolders)

const DUMP = "inbox/web/dump"

describe("desk_inbox_read view", () => {
  test("says what an item is, its tree and its largest files", async () => {
    const { root, file } = await threeItems()
    expect(await view(file, PHOTOS)).toStrictEqual({
      root,
      path: PHOTOS,
      source: "chat",
      kind: "folder",
      wait_days: 40,
      bytes: 50,
      files: 2,
      overdue_after_days: null,
      changed: expect.any(String),
      tree: [
        { path: `${PHOTOS}/a`, kind: "file", bytes: 20 },
        { path: `${PHOTOS}/b`, kind: "file", bytes: 30 },
      ],
      tree_total: 2,
      largest: [
        { path: `${PHOTOS}/b`, bytes: 30 },
        { path: `${PHOTOS}/a`, bytes: 20 },
      ],
      links_cut: [],
      links_cut_total: 0,
      git_ties: [],
      git_ties_total: 0,
      instruction_files: [],
      instruction_files_total: 0,
      unread: [],
      unread_total: 0,
    })
  })

  test("names what a move would break and what harnesses take for instructions", async () => {
    const { root, file } = await inboxDesk()
    await put(root, `${DUMP}/a/b/AGENTS.md`, 1)
    await put(root, `${DUMP}/repo/.git/worktrees/topic/gitdir`, 1)
    await symlink("../../elsewhere", join(root, DUMP, "out"))
    await symlink(join(root, DUMP, "a"), join(root, DUMP, "into"))
    const result = await view(file, DUMP, { depth: 1 }, { inbox_wait_days: 1 })
    expect(result).toMatchObject({
      source: "web",
      holds_instructions: true,
      overdue_after_days: 1,
      links_cut: [`${DUMP}/into`, `${DUMP}/out`],
      git_ties: [{ path: `${DUMP}/repo`, kind: "has_worktrees" }],
      instruction_files: [`${DUMP}/a/b/AGENTS.md`, `${DUMP}/repo/.git`],
      tree_total: 4,
    })
    expect(JSON.stringify(result)).not.toContain("elsewhere")
  })

  test("views a loose file and a loose link as themselves", async () => {
    const { root, file } = await threeItems()
    await symlink("../drafts", join(root, "inbox/linked"))
    expect(await view(file, LOOSE, {}, { inbox_wait_days: 3 })).toMatchObject({
      source: null,
      kind: "file",
      overdue: true,
      tree: [],
      largest: [],
    })
    expect(await view(file, "inbox/linked")).toMatchObject({
      source: null,
      kind: "link",
      tree: [],
      links_cut: ["inbox/linked"],
    })
  })

  test("gives the path as the desk and the disk spell it", async () => {
    const { root, file } = await threeItems()
    expect((await view(file, "INBOX/mail/letter.eml")).path).toBe(LETTER)
    if (!(await foldsCase(root))) return
    expect(await view(file, "Inbox/MAIL/Letter.EML")).toMatchObject({ path: LETTER, source: "mail" })
    expect((await view(file, "inbox/LOOSE.pdf")).path).toBe(LOOSE)
  })

  test("takes what is not there for no item", async () => {
    const { root, file } = await threeItems()
    await writeFile(join(root, "inbox/.DS_Store"), "")
    await writeFile(join(root, "inbox/mail/desktop.ini"), "")
    for (const path of [
      "inbox/none",
      "inbox/mail/none",
      "inbox/none/letter.eml",
      "inbox/loose.pdf/x",
      "inbox/.DS_Store",
      "inbox/mail/desktop.ini",
      `inbox/mail/${"long".repeat(100)}`,
    ]) {
      await expect(view(file, path)).rejects.toMatchObject({
        code: "not_found",
        message: `There is no item "${path}".`,
        details: { reason: "unknown_item" },
      })
    }
  })

  test("says that the walk ended at its limit", async () => {
    const { file } = await threeItems()
    await withEntryLimit(2, async () => {
      expect(await view(file, PHOTOS)).toMatchObject({ incomplete: true, limit_reached: true, files: 1 })
    })
  })
})
