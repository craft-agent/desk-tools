import { afterEach, describe, expect, test } from "bun:test"
import { chmod, mkdir, symlink, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { makeFolders, removeTemporaryFolders, temporaryFolder } from "../layout/load.testing"
import { gitFileTie, isRepository, worktreeHolder, type GitTie } from "./git-ties"
import { gitForm } from "./read.testing"
import { measure, READ_LIMITS, walkBudget } from "./walk"

afterEach(removeTemporaryFolders)

const unlessRoot = test.skipIf(process.getuid?.() === 0)

const LINKED = "gitdir: /elsewhere/repo/.git/worktrees/topic\n"

async function write(root: string, path: string, content = ""): Promise<void> {
  await mkdir(dirname(join(root, path)), { recursive: true })
  await writeFile(join(root, path), content)
}

/** The record a repository keeps of each of these linked worktrees. */
async function records(root: string, ...worktrees: string[]): Promise<void> {
  for (const worktree of worktrees) await write(root, `${worktree}/gitdir`, "/elsewhere/.git\n")
}

async function tiesOf(path: string): Promise<GitTie[]> {
  return (await measure(path, walkBudget(READ_LIMITS)))!.gitTies.items
}

const linked = (path: string): GitTie => ({ path, kind: "linked_worktree" })
const holding = (path: string): GitTie => ({ path, kind: "has_worktrees" })
const separate = (path: string): GitTie => ({ path, kind: "separate_repository" })

describe("gitFileTie", () => {
  test("takes a path into worktrees for that of a linked worktree, wherever it leads", () => {
    for (const content of [
      LINKED,
      "gitdir: ../main/.git/worktrees/topic",
      "gitdir: worktrees/topic\r\n",
      "gitdir: C:/repo/.git/modules/sub/worktrees/topic\nanything",
    ]) {
      expect(gitFileTie(content, 0)).toBe("linked_worktree")
    }
  })

  test("takes any other path that a move would break for a repository apart", () => {
    for (const [content, depth] of [
      ["gitdir: /elsewhere/repo.git\n", 3],
      ["gitdir: ../.git/modules/sub\n", 0],
      ["gitdir: ../../repo.git", 1],
      ["gitdir: sub/../../repo.git", 0],
      ["gitdir: ../item/.bare", 0],
    ] as const) {
      expect(gitFileTie(content, depth)).toBe("separate_repository")
    }
  })

  test("takes nothing for a path that stays in the item, or for no path", () => {
    for (const [content, depth] of [
      ["gitdir: ./.bare\n", 0],
      ["gitdir: .bare", 0],
      ["gitdir: ../.git/modules/sub\n", 1],
      ["gitdir: ../../.git/modules/libs/sub", 2],
      ["", 0],
      ["gitdir:", 0],
      ["gitdir:/repo/.git/worktrees/topic\n", 0],
      [" gitdir: /repo/.git/worktrees/topic\n", 0],
      ["\ngitdir: /repo/.git/worktrees/topic\n", 0],
      ["see worktrees/topic\n", 0],
    ] as const) {
      expect(gitFileTie(content, depth)).toBeUndefined()
    }
  })
})

describe("worktreeHolder", () => {
  test("gives what holds the .git where the record lies in one", () => {
    expect(worktreeHolder(".git/worktrees/topic/gitdir")).toBe(".")
    expect(worktreeHolder("a/b/.git/worktrees/topic/gitdir")).toBe("a/b")
    expect(worktreeHolder(".git/modules/sub/worktrees/topic/gitdir")).toBe(".")
    expect(worktreeHolder("a/.git/modules/libs/sub/modules/deep/worktrees/topic/gitdir")).toBe("a")
    expect(worktreeHolder("a\nb/.git/worktrees/topic/gitdir")).toBe("a\nb")
  })

  test("gives the repository's own folder where it lies in no .git", () => {
    expect(worktreeHolder("site.git/worktrees/topic/gitdir")).toBe("site.git")
    expect(worktreeHolder("a/.bare/worktrees/topic/gitdir")).toBe("a/.bare")
    expect(worktreeHolder("worktrees/topic/gitdir")).toBe(".")
  })

  test("gives nothing for a file that is no such record", () => {
    for (const path of [
      "gitdir",
      "topic/gitdir",
      "worktrees/gitdir",
      "worktrees/topic/deeper/gitdir",
      "old-worktrees/topic/gitdir",
      "worktrees/topic/gitdir.bak",
      "worktrees/topic/commondir",
    ]) {
      expect(worktreeHolder(path)).toBeUndefined()
    }
  })
})

describe("isRepository", () => {
  test("takes a bare one, one whose .git has that form and a folder called .git", async () => {
    const root = await temporaryFolder()
    await gitForm(root, "bare")
    await gitForm(root, "cloned/.git")
    await makeFolders(root, "own/.git")
    for (const path of ["bare", "cloned", "own/.git"]) expect(await isRepository(join(root, path))).toBe(true)
  })

  test("takes no folder for one by a name in it or a part of the form, and nothing that is no folder", async () => {
    const root = await temporaryFolder()
    await gitForm(root, "bare")
    await write(root, "with-file/.git")
    await write(root, "pointed/.git", LINKED)
    await makeFolders(root, "with-folder/.git", "no-head/.git/objects", "no-head/.git/refs", "no-refs/objects")
    await write(root, "no-refs/HEAD")
    await write(root, "file/.git")
    await makeFolders(root, "with-link")
    await symlink("../bare", join(root, "with-link/.git"))
    await symlink("bare", join(root, "link"))
    for (const path of [
      "with-file",
      "pointed",
      "with-folder",
      "with-link",
      "no-head",
      "no-refs",
      "link",
      "file/.git",
      "bare/HEAD",
      "missing",
    ]) {
      expect(await isRepository(join(root, path))).toBe(false)
    }
  })
})

describe("measure on a repository", () => {
  test("names one with worktrees once, its own or those of a submodule", async () => {
    const root = await temporaryFolder()
    await records(
      root,
      "two/.git/worktrees/first",
      "two/.git/worktrees/second",
      "two/.git/modules/sub/worktrees/third",
      "modules-only/.git/modules/libs/sub/worktrees/topic",
      ".git/worktrees/topic",
    )
    expect((await measure(root, walkBudget(READ_LIMITS)))!.gitTies).toEqual({
      total: 3,
      items: [holding("."), holding("modules-only"), holding("two")],
    })
  })

  test("names a bare one by its own folder, also where it is the item", async () => {
    const root = await temporaryFolder()
    await write(root, "site.git/HEAD", "ref: refs/heads/main\n")
    await records(root, "site.git/worktrees/topic")
    expect(await tiesOf(root)).toEqual([holding("site.git")])
    expect(await tiesOf(join(root, "site.git"))).toEqual([holding(".")])
  })

  test("takes none without a record that is a file", async () => {
    const root = await temporaryFolder()
    await makeFolders(root, "bare/.git/worktrees/topic", "folder/.git/worktrees/topic/gitdir", "linked/.git")
    await records(root, "elsewhere/worktrees-of/topic")
    await makeFolders(root, "pointer", "link/.git/worktrees/topic")
    await symlink("../../elsewhere/worktrees-of", join(root, "linked/.git/worktrees"))
    await symlink("../elsewhere", join(root, "pointer/.git"))
    await symlink("/elsewhere", join(root, "link/.git/worktrees/topic/gitdir"))
    expect(await tiesOf(root)).toEqual([])
  })
})

describe("measure on a .git file", () => {
  test("names the folder that holds that of a linked worktree, at the top and below", async () => {
    const root = await temporaryFolder()
    await write(root, ".git", LINKED)
    await write(root, "a/b/.git", `${LINKED}${"x".repeat(10_000)}`)
    expect(await tiesOf(root)).toEqual([linked("."), linked("a/b")])
  })

  test("takes a folder whose .git file leads into .bare beside it for tied by the worktrees alone", async () => {
    const root = await temporaryFolder()
    await write(root, ".git", "gitdir: ./.bare\n")
    await write(root, "main/.git", `gitdir: ${join(root, ".bare/worktrees/main")}\n`)
    await records(root, ".bare/worktrees/main")
    expect(await tiesOf(root)).toEqual([holding(".bare"), linked("main")])
  })

  test("names a submodule alone, and not one that lies with its repository", async () => {
    const root = await temporaryFolder()
    await write(root, "super/.git/modules/sub/HEAD")
    await write(root, "super/sub/.git", "gitdir: ../.git/modules/sub\n")
    expect(await tiesOf(join(root, "super/sub"))).toEqual([separate(".")])
    expect(await tiesOf(join(root, "super"))).toEqual([])
  })

  test("names a repository apart for an absolute path, into the item or out of it", async () => {
    const root = await temporaryFolder()
    await write(root, "item/inside/.git", `gitdir: ${join(root, "item/store")}\n`)
    await write(root, "item/outside/.git", `gitdir: ${join(root, "store")}\n`)
    await write(root, "item/back/.git", "gitdir: ../../item/store\n")
    expect(await tiesOf(join(root, "item"))).toEqual([separate("back"), separate("inside"), separate("outside")])
  })

  test("takes nothing from a link, another name or a file that says something else", async () => {
    const root = await temporaryFolder()
    await write(root, "garbage/.git", "\u0000\u0001 worktrees/topic")
    await write(root, "empty/.git")
    await write(root, "real", LINKED)
    await makeFolders(root, "link")
    await symlink("../real", join(root, "link/.git"))
    await write(root, "other-name/.gitx", LINKED)
    expect(await tiesOf(root)).toEqual([])
  })

  unlessRoot("names the folder of one that cannot be read, and still counts it", async () => {
    const root = await temporaryFolder()
    await write(root, "a/.git", LINKED)
    await write(root, "b/.git", LINKED)
    await write(root, "b/other", "x")
    const locked = ["a/.git", "b/.git"].map((path) => join(root, path))
    for (const file of locked) await chmod(file, 0o000)
    try {
      const measured = await measure(root, walkBudget(READ_LIMITS))
      expect(measured).toMatchObject({ files: 3, gitTies: { total: 0 }, unread: { total: 2, items: ["a", "b"] } })
    } finally {
      for (const file of locked) await chmod(file, 0o600)
    }
  })

  test("takes none for an item that is the .git file itself", async () => {
    const root = await temporaryFolder()
    await write(root, ".git", LINKED)
    expect(await tiesOf(join(root, ".git"))).toEqual([])
  })
})
