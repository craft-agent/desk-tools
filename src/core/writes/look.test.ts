import { afterEach, describe, expect, test } from "bun:test"
import { chmod, lstat, lutimes, rm, symlink, utimes, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { gitForm } from "../items/read.testing"
import { walkBudget } from "../items/walk"
import { makeFolders, removeTemporaryFolders, temporaryFolder, withMode } from "../layout/load.testing"
import { digester, lookThrough, WRITE_LIMITS } from "./look"
import { DRAFTS, put, refused, writesDesk } from "./writes.testing"

afterEach(removeTemporaryFolders)

const unlessRoot = test.skipIf(process.getuid?.() === 0)

/** Runs `check` while a write looks through no more than so much. */
async function withLimits(entries: number, ms: number, check: () => Promise<void>): Promise<void> {
  const limits = { ...WRITE_LIMITS }
  Object.assign(WRITE_LIMITS, { entries, ms })
  try {
    await check()
  } finally {
    Object.assign(WRITE_LIMITS, limits)
  }
}

describe("what a walk refuses", () => {
  test("more than one budget for all items holds", async () => {
    const { root, file } = await writesDesk()
    for (const path of ["a/1", "a/2", "b/1", "b/2"]) await put(root, `${DRAFTS}/${path}`)
    const paths = [`${DRAFTS}/a`, `${DRAFTS}/b`]
    await withLimits(4, 5_000, async () => {
      expect(await refused(file, paths)).toMatchObject({
        code: "invalid_argument",
        message:
          "The items hold more than 4 entries or take longer than 5 seconds to look through. Move fewer in one call, or a large one with your own tools.",
        details: { reason: "too_large" },
      })
    })
    await withLimits(50_000, 0, async () => {
      expect(await refused(file, paths)).toMatchObject({ details: { reason: "too_large" } })
    })
  })

  unlessRoot("what the system does not let it look at, with where", async () => {
    const { root, file } = await writesDesk()
    await put(root, `${DRAFTS}/job/locked/a`)
    await withMode(join(root, `${DRAFTS}/job/locked`), 0o000, async () => {
      expect(await refused(file, [`${DRAFTS}/job`])).toMatchObject({
        code: "forbidden",
        details: { reason: "unreadable", unread: [`${DRAFTS}/job/locked`] },
      })
    })
  })

  // Only a mount puts a folder of another volume into an item, so the numbers are given as one would make them.
  test("the first folder of another volume, and no file of one", async () => {
    const root = await temporaryFolder()
    await put(root, "file")
    const entry = async (path: string, of: string, dev: bigint) => ({
      path,
      stats: Object.assign(await lstat(join(root, of), { bigint: true }), { dev }),
    })
    const entries = [await entry(".", ".", 1n), await entry("file", "file", 2n)]
    const mountedOf = (met: typeof entries) => {
      const digests = digester()
      met.forEach(digests.add)
      return digests.result().mounted
    }
    expect(mountedOf(entries)).toBeUndefined()
    expect(mountedOf([...entries, await entry("mounted", ".", 2n), await entry("mounted/more", ".", 3n)])).toBe(
      "mounted",
    )
  })

  test("what git has tied to its place, each folder with its kind", async () => {
    const { root, file } = await writesDesk()
    await put(root, `${DRAFTS}/job/tree/.git`, "gitdir: /somewhere/.git/worktrees/tree\n")
    await gitForm(root, `${DRAFTS}/job/main/.git`)
    await put(root, `${DRAFTS}/job/main/.git/worktrees/x/gitdir`, "/somewhere/x/.git\n")
    await put(root, `${DRAFTS}/job/apart/.git`, "gitdir: /elsewhere/repo\n")
    const found = await refused(file, [`${DRAFTS}/job`])
    expect(found.message).toBe(
      `"${DRAFTS}/job" cannot be moved, since git has tied it to its place: "${DRAFTS}/job/apart" is a folder whose repository lies apart from it, "${DRAFTS}/job/main" is a repository that has linked worktrees, "${DRAFTS}/job/tree" is a linked worktree. Let git move or remove it first.`,
    )
    expect(found).toMatchObject({
      code: "invalid_argument",
      details: {
        reason: "linked_worktree",
        git_ties: [
          { path: `${DRAFTS}/job/apart`, kind: "separate_repository" },
          { path: `${DRAFTS}/job/main`, kind: "has_worktrees" },
          { path: `${DRAFTS}/job/tree`, kind: "linked_worktree" },
        ],
      },
    })
  })
})

describe("the pin and the content of an item", () => {
  async function item() {
    const root = await temporaryFolder()
    await makeFolders(root, "job/sub")
    await writeFile(join(root, "job/sub/a.txt"), "one")
    await symlink("sub/a.txt", join(root, "job/link"))
    const at = join(root, "job")
    const look = async () => lookThrough({ at, path: "job", way: [] }, walkBudget(WRITE_LIMITS))
    return { at, look, before: await look() }
  }

  test("are the same for the same state", async () => {
    const { look, before } = await item()
    const after = await look()
    expect([after.pin, after.content]).toEqual([before.pin, before.content])
  })

  test("stay the same where only a folder's time changed and a .DS_Store came", async () => {
    const { at, look, before } = await item()
    await utimes(join(at, "sub"), 1000, 1000)
    await writeFile(join(at, "sub/.DS_Store"), "x")
    await writeFile(join(at, ".DS_Store"), "x")
    const after = await look()
    expect([after.pin, after.content]).toEqual([before.pin, before.content])
  })

  test.each<[string, (at: string) => Promise<unknown>]>([
    ["a file's content", (at) => writeFile(join(at, "sub/a.txt"), "two")],
    ["a file's mode", (at) => chmod(join(at, "sub/a.txt"), 0o600)],
    ["a folder's mode", (at) => chmod(join(at, "sub"), 0o700)],
    ["a file's time", (at) => utimes(join(at, "sub/a.txt"), 1000, 1000)],
    [
      "a link's target",
      async (at) => {
        await rm(join(at, "link"))
        await symlink("sub", join(at, "link"))
      },
    ],
    ["an entry that came", (at) => writeFile(join(at, "sub/b.txt"), "x")],
    ["an entry that went", (at) => rm(join(at, "sub/a.txt"))],
  ])("differ after %s changed", async (_, change) => {
    const { at, look, before } = await item()
    await change(at)
    const after = await look()
    expect(after.pin).not.toBe(before.pin)
    expect(after.content).not.toBe(before.content)
  })

  test("differ in the pin alone where the time an entry last changed is all that did", async () => {
    const { at, look, before } = await item()
    await lutimes(join(at, "link"), 1000, 1000)
    const after = await look()
    expect(after.pin).not.toBe(before.pin)
    expect(after.content).toBe(before.content)
  })
})
