import { afterEach, describe, expect, spyOn, test } from "bun:test"
import { chmod, rm, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { gitForm } from "../items/read.testing"
import { deskOf, removeTemporaryFolders, withMode } from "../layout/load.testing"
import { realDisk } from "../moves/disk"
import { WRITE_LIMITS } from "../writes/look"
import { DRAFTS, namesIn, put, writesDesk } from "../writes/writes.testing"
import { box, recordOf } from "./read.testing"
import { bring, letGo, reasonsBack, refusedBack } from "./restore.testing"

afterEach(removeTemporaryFolders)

const DEEP = `${DRAFTS}/job/sub/a.txt`

/** A file two folders down in a draft that was let go. */
async function deep() {
  const desk = await writesDesk()
  await put(desk.root, DEEP, "a")
  const items = await letGo(desk.file, [DEEP])
  return { ...desk, items }
}

describe("the way to a place", () => {
  const ways = {
    "a link": async (root: string) => symlink(join(root, "Projects/Ledger"), join(root, `${DRAFTS}/job/sub`)),
    "a repository": async (root: string) => gitForm(root, `${DRAFTS}/job/sub/.git`),
    "a file": async (root: string) => writeFile(join(root, `${DRAFTS}/job/sub`), "x"),
  }

  test.each(Object.entries(ways))("is out of reach through %s", async (_, obstruct) => {
    const { root, file, items } = await deep()
    await rm(join(root, `${DRAFTS}/job/sub`), { recursive: true })
    await obstruct(root)
    const error = await refusedBack(file, items)
    expect([error.code, error.details, error.message]).toEqual([
      "forbidden",
      { reason: "out_of_reach" },
      `"${DEEP}" is out of reach: the way there goes through a link, a repository or something that is no folder.`,
    ])
    expect(await namesIn(root, "Projects/Ledger")).toEqual([])
  })

  test("may get a folder from somebody else meanwhile, which stays theirs where the move fails", async () => {
    const { root, file, items } = await deep()
    const job = join(root, `${DRAFTS}/job`)
    await rm(job, { recursive: true })
    const { mkdir: make, link } = realDisk
    const theirs = spyOn(realDisk, "mkdir").mockImplementation(async (at, mode) => {
      if (at === job) await make(at)
      await make(at, mode)
    })
    const failing = spyOn(realDisk, "link").mockImplementation(async (from, to) => {
      if (to === join(root, DEEP)) throw Object.assign(new Error(to), { code: "EIO" })
      await link(from, to)
    })
    try {
      expect((await refusedBack(file, items)).code).toBe("upstream_error")
      expect([await namesIn(root, DRAFTS), await namesIn(root, `${DRAFTS}/job`)]).toEqual([["job"], []])
      failing.mockRestore()
      await rm(job, { recursive: true })
      expect((await bring(file, items)).restored).toMatchObject([{ path: DEEP, made: [`${DRAFTS}/job/sub`] }])
    } finally {
      theirs.mockRestore()
      failing.mockRestore()
    }
  })

  test("may go through a draft's own folder that is a repository", async () => {
    const { root, file, items } = await deep()
    await gitForm(root, `${DRAFTS}/job/.git`)
    expect((await bring(file, items)).totals.items).toBe(1)
  })

  test("may not go through a repository in a kept folder or a source", async () => {
    const { root, file } = await writesDesk()
    await gitForm(root, "Projects/Acme/docs/.git")
    await gitForm(root, "inbox/scans/.git")
    const kept = await box(root, "Projects/Acme", 1, recordOf("docs/a"))
    const sent = await box(root, "inbox", 1, recordOf("scans/a"))
    const asked = [
      { entry: kept, to: "Projects/Acme/docs/a" },
      { entry: sent, to: "inbox/scans/a" },
    ]
    expect(await reasonsBack(file, asked)).toEqual(["out_of_reach", "out_of_reach"])
  })
})

describe("the items of one call", () => {
  test("do not touch each other", async () => {
    const { root, file, items } = await deep()
    const [item] = items
    const twin = { entry: await box(root, "Projects/Acme", 1, recordOf("drafts/job/sub/A.txt")) }
    const around = { entry: await box(root, "Projects/Acme", 2, recordOf("drafts/job", { kind: "folder" })) }
    await rm(join(root, around.entry, "item/job"))
    await put(root, `${around.entry}/item/job/x`)
    await rm(join(root, `${DRAFTS}/job`), { recursive: true })
    const asked = [item!, item!, { ...twin, to: `${DRAFTS}/job/sub/A.txt` }, { ...around, to: `${DRAFTS}/job` }]
    const error = await refusedBack(file, asked)
    const { refused } = error.details as { refused: { reason: string; message: string }[] }
    expect(refused.map(({ reason }) => reason)).toEqual(["overlap", "overlap", "overlap"])
    expect(refused.map(({ message }) => message)).toEqual([
      `"${DEEP}" lies in "${DRAFTS}/job". Move one of them in a call of its own.`,
      `"${item!.entry}" and "${item!.entry}" are one item. Give it once.`,
      `"${item!.entry}" and "${twin.entry}" would both lie at "${DEEP}". Give one of them.`,
    ])
    expect(await namesIn(root, DRAFTS)).toEqual([])
  })
})

describe("the folders that a restore changes", () => {
  test.each([
    ["the nearest one on the way", `${DRAFTS}/job/sub`],
    ["the box", "box"],
    ["the folder of the item in it", "box/item"],
  ])("have to be writable: %s", async (_, locked) => {
    const { root, file, items } = await deep()
    const folder = join(root, locked.replace("box", items[0]!.entry))
    await withMode(folder, 0o500, async () => {
      expect(await reasonsBack(file, items)).toEqual(["not_writable"])
    })
  })

  test("include the trash where a file is replaced", async () => {
    const { root, file, items } = await deep()
    await put(root, DEEP, "new")
    await withMode(join(root, "Projects/Acme/.trash"), 0o500, async () => {
      expect(await reasonsBack(file, [{ ...items[0]!, replace: true }])).toEqual(["not_writable"])
    })
  })
})

describe("what the walk finds", () => {
  test("asks for instruction_files where files that harnesses load come back into a project", async () => {
    const { root, file } = await writesDesk()
    await put(root, `${DRAFTS}/job/AGENTS.md`)
    await gitForm(root, `${DRAFTS}/job/.git`)
    const [item] = await letGo(file, [`${DRAFTS}/job`])
    const error = await refusedBack(file, [item!])
    expect([error.code, error.details]).toEqual([
      "invalid_argument",
      { reason: "instruction_files", files: [`${DRAFTS}/job/.git`, `${DRAFTS}/job/AGENTS.md`] },
    ])
    expect(error.message).toBe(
      `"${item!.entry}" holds files that harnesses take for instructions: "${DRAFTS}/job/.git", "${DRAFTS}/job/AGENTS.md". Tell the person, and say instruction_files: true.`,
    )
    expect((await bring(file, [{ ...item!, instruction_files: true }])).totals.items).toBe(1)
  })

  test.each([
    ["its new name", "drafts/CLAUDE.md"],
    ["a folder on the way", "drafts/job/.claude/settings.json"],
    ["a folder that counts only there", "drafts/job/.github/mcp.json"],
  ])("judges an item by %s", async (_, from) => {
    const { root, file } = await writesDesk()
    const entry = await box(root, "Projects/Acme", 1, recordOf(from))
    const to = `Projects/Acme/${from}`
    const error = await refusedBack(file, [{ entry, to }])
    expect(error.details).toEqual({ reason: "instruction_files", files: [to] })
  })

  test("asks for nothing where a draft comes back into a drafts' folder with a name that harnesses know", async () => {
    const drafts = "Work/one/.agent"
    const areas = [{ name: "Work", form: { kept: ["docs"] } }]
    const { root, file } = await deskOf(areas, [], { drafts: { folder: ".agent" } })
    await put(root, `${drafts}/job/a.txt`)
    await put(root, `${drafts}/rules/a.md`)
    const items = await letGo(file, [`${drafts}/job`, `${drafts}/rules`])
    expect((await bring(file, [items[0]!])).totals.items).toBe(1)
    const error = await refusedBack(file, [items[1]!])
    expect(error.details).toEqual({ reason: "instruction_files", files: [`${drafts}/rules`] })
  })

  test("asks for it at the root's drafts too, and never in the inbox", async () => {
    const { root, file } = await writesDesk()
    await put(root, "drafts/job/CLAUDE.md")
    await put(root, "inbox/scans/CLAUDE.md")
    const items = await letGo(file, ["drafts/job", "inbox/scans/CLAUDE.md"])
    expect(await reasonsBack(file, [items[0]!])).toEqual(["instruction_files"])
    expect((await bring(file, [items[1]!])).totals.items).toBe(1)
  })

  test("refuses an item that cannot be seen whole, or is too large", async () => {
    const { root, file } = await writesDesk()
    await put(root, `${DRAFTS}/job/locked/a`)
    const items = await letGo(file, [`${DRAFTS}/job`])
    const locked = join(root, items[0]!.entry, "item/job/locked")
    await chmod(locked, 0o000)
    try {
      expect(await reasonsBack(file, items)).toEqual(["unreadable"])
    } finally {
      await chmod(locked, 0o700)
    }
    const limit = WRITE_LIMITS.entries
    WRITE_LIMITS.entries = 2
    try {
      expect(await reasonsBack(file, items)).toEqual(["too_large"])
    } finally {
      WRITE_LIMITS.entries = limit
    }
  })

  test("refuses a linked worktree, as a discard does", async () => {
    const { root, file } = await writesDesk()
    await put(root, `${DRAFTS}/job/a`)
    const [item] = await letGo(file, [`${DRAFTS}/job`])
    await put(root, `${item!.entry}/item/job/tree/.git`, "gitdir: /elsewhere/.git/worktrees/tree\n")
    expect(await reasonsBack(file, [item!])).toEqual(["linked_worktree"])
  })

  test("is not looked for where a way is out of reach", async () => {
    const { root, file } = await writesDesk()
    await put(root, `${DRAFTS}/job/CLAUDE.md`)
    const [item] = await letGo(file, [`${DRAFTS}/job/CLAUDE.md`])
    await rm(join(root, `${DRAFTS}/job`), { recursive: true })
    await symlink("nowhere", join(root, `${DRAFTS}/job`))
    expect(await reasonsBack(file, [item!])).toEqual(["out_of_reach"])
  })
})
