import { afterEach, describe, expect, test } from "bun:test"
import { readdir } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders } from "../layout/load.testing"
import { invoke } from "../tool"
import { ACME, box, discarded, draftsDesk, emptyBox, fromsOf, leftoverBox, list, recordOf, tool } from "./read.testing"

afterEach(removeTemporaryFolders)

async function filledDesk() {
  const desk = await draftsDesk(["inbox/mail"])
  await discarded(desk.root, ACME, "drafts/job/a.txt", "four")
  await discarded(desk.root, "inbox", "mail/note.eml", "xx")
  await discarded(desk.root, "", "drafts/old/b", "xxx")
  return desk
}

describe("desk_trash_read list", () => {
  test("is a read of the trash toolset", () => {
    expect(tool).toMatchObject({ id: "desk_trash_read", class: "read", toolset: "trash" })
  })

  test("names the command that frees the space, where anything lies there", async () => {
    const { file } = await filledDesk()
    expect((await list(file)).to_free_space).toBe(
      `Nothing is freed before a person empties the trash. In a terminal of their own, this command goes through the whole desk, shows what lies in its trashes and asks before it deletes any of it: demo-cli trash empty ${file}`,
    )
    expect(await list(file, { min_days: 1 })).not.toHaveProperty("to_free_space")
  })

  test("gives a row for each box, where it lay from the root", async () => {
    const { root, file } = await filledDesk()
    const result = await list(file)
    expect(fromsOf(result).sort()).toEqual([`${ACME}/drafts/job/a.txt`, "drafts/old/b", "inbox/mail/note.eml"])
    const row = result.entries.find(({ from }: any) => from.startsWith(ACME))
    const [name] = (await readdir(join(root, ACME, ".trash"))).filter((entry) => entry !== ".gitignore")
    expect(row).toEqual({
      entry: `${ACME}/.trash/${name}`,
      from: `${ACME}/drafts/job/a.txt`,
      kind: "file",
      bytes: 4,
      files: 1,
      discarded: expect.any(String),
      days: 0,
      reason: "discarded",
    })
    expect(result).toMatchObject({
      root,
      totals: { entries: 3, files: 3, bytes: 9, leftovers: 0, empty: 0 },
      unread: [],
      unread_total: 0,
      left_out: ["Projects"],
    })
    expect(result).not.toHaveProperty("limit_reached")
    expect(result).not.toHaveProperty("cursor")
  })

  test("says nothing where there is no trash", async () => {
    const { file } = await draftsDesk()
    expect(await list(file)).toMatchObject({ entries: [], totals: { entries: 0 }, unread: [] })
  })

  test("keeps one project's, those of no project, and those old enough", async () => {
    const { root, file } = await filledDesk()
    await box(root, ACME, 1, recordOf("drafts/job/old", {}, 40))
    const one = await list(file, { project: "acme" })
    expect(fromsOf(one)).toEqual([`${ACME}/drafts/job/a.txt`, `${ACME}/drafts/job/old`])
    expect(one).not.toHaveProperty("left_out")
    const none = await list(file, { no_project: true })
    expect(fromsOf(none).sort()).toEqual(["drafts/old/b", "inbox/mail/note.eml"])
    expect(none).not.toHaveProperty("left_out")
    const old = await list(file, { min_days: 40 })
    expect(old).toMatchObject({ entries: [{ days: 40 }], totals: { entries: 1 } })
    expect((await list(file, { min_days: 41 })).entries).toEqual([])
  })

  test("refuses both project and no_project, and another method", async () => {
    const { file } = await filledDesk()
    await expect(list(file, { project: "Acme", no_project: true })).rejects.toMatchObject({
      code: "invalid_argument",
      message: "Give project or no_project, not both.",
    })
    await expect(invoke(tool, { method: "view" }, { cwd: "/" })).rejects.toMatchObject({ code: "invalid_argument" })
  })

  test("leaves the closed places out and names them", async () => {
    const { file } = await filledDesk()
    const result = await list(file, {}, { clearance: "public" })
    expect(result).toMatchObject({ entries: [], left_out: ["Projects", "Home", "inbox", "drafts"] })
  })

  test("marks a leftover and an empty record, which free nothing", async () => {
    const { root, file } = await draftsDesk()
    await discarded(root, ACME, "drafts/job/real", "xx")
    await leftoverBox(root, ACME, "drafts/job/was", "drafts/job/now")
    await emptyBox(root, ACME, "drafts/job/never")
    const result = await list(file, { sort: "name" })
    const [never, real, was] = result.entries
    expect(never).toMatchObject({ from: `${ACME}/drafts/job/never`, empty: true, bytes: 4 })
    expect(real).not.toHaveProperty("empty")
    expect(real).not.toHaveProperty("leftover")
    expect(was).toMatchObject({ from: `${ACME}/drafts/job/was`, leftover: true, reason: "given_up" })
    expect(result.totals).toEqual({ entries: 3, files: 1, bytes: 2, leftovers: 1, empty: 1 })
  })
})
