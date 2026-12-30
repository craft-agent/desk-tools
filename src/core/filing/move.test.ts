import { afterEach, describe, expect, test } from "bun:test"
import { chmod, lstat, lutimes, readFile, symlink, utimes } from "node:fs/promises"
import { join } from "node:path"
import { gitForm } from "../items/read.testing"
import { deskOf, makeFolders, removeTemporaryFolders } from "../layout/load.testing"
import { bring, stateOf } from "../trash/restore.testing"
import { namesIn, put, recordIn } from "../writes/writes.testing"
import { JOB, jobDesk, sort, tool } from "./move.testing"

afterEach(removeTemporaryFolders)

const PAST = 1_600_000_000

const textAt = (root: string, path: string) => readFile(join(root, path), "utf8")

describe("a move out of the inbox", () => {
  test("takes items of two sources and a loose one into a draft, as they were", async () => {
    const { root, file } = await jobDesk()
    await put(root, "inbox/mail/report.pdf", "report")
    await put(root, "inbox/scans/shots/a.png", "png")
    await symlink("../outside", join(root, "inbox/scans/shots/out"))
    await put(root, "inbox/loose.txt", "l")
    await chmod(join(root, "inbox/mail/report.pdf"), 0o640)
    await chmod(join(root, "inbox/scans/shots"), 0o750)
    for (const path of ["inbox/mail/report.pdf", "inbox/scans/shots/a.png", "inbox/scans/shots", "inbox/loose.txt"]) {
      await utimes(join(root, path), PAST, PAST)
    }
    await lutimes(join(root, "inbox/scans/shots/out"), PAST, PAST)
    const from = ["inbox/mail/report.pdf", "inbox/scans/shots", "inbox/loose.txt"]
    const to = [`${JOB}/in/report.pdf`, `${JOB}/in/shots`, `${JOB}/loose.txt`]
    const before = await Promise.all(from.map((path) => stateOf(root, path)))
    const inside = await stateOf(root, "inbox/scans/shots/a.png")

    const result = await sort(
      file,
      from.map((path, index) => ({ from: path, to: to[index]! })),
    )
    expect(result).toEqual({
      root,
      destination: JOB,
      moved: [
        { from: from[0], path: to[0], kind: "file", bytes: 6, files: 1, made: [`${JOB}/in`] },
        {
          from: from[1],
          path: to[1],
          kind: "folder",
          bytes: 13,
          files: 2,
          links_cut: [`${JOB}/in/shots/out`],
          links_cut_total: 1,
        },
        { from: from[2], path: to[2], kind: "file", bytes: 1, files: 1 },
      ],
      totals: { items: 3, files: 4, bytes: 20 },
    })
    expect(tool.output.safeParse(result).success).toBe(true)
    expect(await Promise.all(to.map((path) => stateOf(root, path)))).toEqual(before)
    expect(await stateOf(root, `${JOB}/in/shots/a.png`)).toEqual(inside)
    expect(await namesIn(root, "inbox")).toEqual([".trash", "mail", "scans"])
    expect([await namesIn(root, "inbox/mail"), await namesIn(root, "inbox/scans")]).toEqual([[], []])
    expect(await namesIn(root, "inbox/.trash")).toEqual([".gitignore"])
  })

  test("takes one file of an item into a kept folder, and says what stays", async () => {
    const { root, file } = await jobDesk()
    await put(root, "inbox/mail/unpacked/a.csv", "a,b")
    await put(root, "inbox/mail/unpacked/notes.txt", "stays")
    const to = "Projects/Acme/docs/data/a.csv"
    const result = await sort(file, [{ from: "inbox/mail/unpacked/a.csv", to }])
    expect(result).toEqual({
      root,
      destination: "Projects/Acme",
      moved: [
        {
          from: "inbox/mail/unpacked/a.csv",
          path: to,
          kind: "file",
          bytes: 3,
          files: 1,
          made: ["Projects/Acme/docs", "Projects/Acme/docs/data"],
        },
      ],
      totals: { items: 1, files: 1, bytes: 3 },
      left_in_items: [{ item: "inbox/mail/unpacked", files: 1, bytes: 5 }],
    })
    expect(tool.output.safeParse(result).success).toBe(true)
    expect(await namesIn(root, "inbox/mail/unpacked")).toEqual(["notes.txt"])
  })

  test("takes what lies in an item into a draft at the root", async () => {
    const { root, file } = await jobDesk()
    await makeFolders(root, "drafts/job")
    await put(root, "inbox/mail/unpacked/sub/a.txt", "a")
    await put(root, "inbox/mail/unpacked/b.txt", "b")
    const result = await sort(file, [{ from: "inbox/mail/unpacked/sub", to: "drafts/job/sub" }])
    expect(result.destination).toBe("drafts/job")
    expect(result.moved[0]).toMatchObject({ path: "drafts/job/sub", kind: "folder", files: 1 })
    expect(await textAt(root, "drafts/job/sub/a.txt")).toBe("a")
  })

  test("goes into a draft whose own folder is under git", async () => {
    const { root, file } = await jobDesk()
    await gitForm(root, `${JOB}/.git`)
    await put(root, "inbox/mail/a.txt", "a")
    await sort(file, [{ from: "inbox/mail/a.txt", to: `${JOB}/sub/a.txt` }])
    expect(await textAt(root, `${JOB}/sub/a.txt`)).toBe("a")
  })

  test("puts a file in the place of one in a draft, which a restore brings back", async () => {
    const { root, file } = await jobDesk()
    await put(root, "inbox/mail/plan.md", "new")
    await put(root, `${JOB}/plan.md`, "older")
    const { moved } = await sort(file, [{ from: "inbox/mail/plan.md", to: `${JOB}/plan.md`, replace: true }])
    const { replaced } = moved[0]
    expect(replaced).toStartWith("Projects/Acme/.trash/")
    expect(await recordIn(root, replaced)).toMatchObject({
      from: "drafts/20260401-site-launch/plan.md",
      reason: "replaced",
    })
    expect(await textAt(root, `${JOB}/plan.md`)).toBe("new")

    await bring(file, [{ entry: replaced, to: `${JOB}/plan.md`, replace: true }])
    expect(await textAt(root, `${JOB}/plan.md`)).toBe("older")
  })

  test("makes the folders for the owner alone in a restricted draft at the root", async () => {
    const drafts = { folder: "drafts", audience: "restricted" }
    const { root, file } = await deskOf([], ["drafts/job", "inbox/mail"], { drafts })
    await put(root, "inbox/mail/a.txt")
    const items = [{ from: "inbox/mail/a.txt", to: "drafts/job/one/two/a.txt" }]
    await sort(file, items, { clearance: "restricted" })
    for (const path of ["drafts/job/one", "drafts/job/one/two"]) {
      expect((await lstat(join(root, path))).mode & 0o777).toBe(0o700)
    }
  })
})
