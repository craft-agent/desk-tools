import { afterEach, describe, expect, test } from "bun:test"
import { chmod, lstat, symlink, utimes, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { layoutFile, makeFolders, removeTemporaryFolders, smallest, temporaryFolder } from "../layout/load.testing"
import { isoTime } from "./draft"
import { draftsDesk, list, pathsOf, put, view } from "./read.testing"

afterEach(removeTemporaryFolders)

const JOB = "drafts/20260401-job"

describe("desk_draft_read on what a move would break", () => {
  test("names links and git ties from the desk's root, and not where a link leads", async () => {
    const { root, file } = await draftsDesk()
    await put(root, `${JOB}/copy/x`, 1)
    await writeFile(join(root, JOB, ".git"), "gitdir: ../../hidden.git\n")
    await put(root, `${JOB}/site.git/worktrees/topic/gitdir`, 1)
    await makeFolders(root, `${JOB}/tree`)
    await writeFile(join(root, JOB, "tree/.git"), "gitdir: /elsewhere/.git/worktrees/tree\n")
    await symlink("../../elsewhere", join(root, JOB, "copy/out"))
    await symlink("x", join(root, JOB, "copy/in"))
    await symlink(join(root, "Projects"), join(root, JOB, "copy/absolute-out"))
    const result = await view(file, JOB)
    expect(result).toMatchObject({
      links_cut: [`${JOB}/copy/out`],
      links_cut_total: 1,
      git_ties: [
        { path: JOB, kind: "separate_repository" },
        { path: `${JOB}/site.git`, kind: "has_worktrees" },
        { path: `${JOB}/tree`, kind: "linked_worktree" },
      ],
      git_ties_total: 3,
    })
    expect(JSON.stringify(result)).not.toContain("elsewhere")
    expect(JSON.stringify(result)).not.toContain("hidden.git")
  })

  test("names a link that leads into the draft by the root as the layout gives it", async () => {
    const root = await temporaryFolder()
    const given = join(await temporaryFolder(), "desk")
    await symlink(root, given)
    const file = await layoutFile(smallest(given))
    await makeFolders(root, `${JOB}`, "drafts/other")
    await symlink(join(given, JOB, "x"), join(root, JOB, "by-given"))
    await symlink(join(root, JOB, "x"), join(root, JOB, "by-real"))
    await symlink(join(given, "drafts/other"), join(root, JOB, "to-other"))
    expect(await view(file, JOB)).toMatchObject({
      root,
      links_cut: [`${JOB}/by-given`, `${JOB}/by-real`],
      links_cut_total: 2,
    })
  })

  test.skipIf(process.getuid?.() === 0)("is incomplete where a .git file cannot be read", async () => {
    const { root, file } = await draftsDesk()
    await put(root, `${JOB}/.git`, 1)
    await chmod(join(root, JOB, ".git"), 0o000)
    try {
      expect(await view(file, JOB)).toMatchObject({ files: 1, incomplete: true, unread: [JOB] })
    } finally {
      await chmod(join(root, JOB, ".git"), 0o600)
    }
  })
})

describe("desk_draft_read on instructions", () => {
  test("marks the drafts that hold such files, counts them and names them in view", async () => {
    const { root, file } = await draftsDesk()
    await put(root, `${JOB}/unpacked/deep/agents.MD`, 1)
    await put(root, `${JOB}/.claude/settings.json`, 1)
    await put(root, "drafts/20260402-plain/.github/workflows/ci.yml", 1)
    await put(root, "drafts/20260402-plain/docs/agents/notes.md", 1)
    await put(root, "drafts/.cursor/rules.mdc", 1)
    const result = await list(file, { sort: "name" })
    expect(result.drafts.map((draft: any) => [draft.path, draft.holds_instructions])).toEqual([
      ["drafts/.cursor", true],
      [JOB, true],
      ["drafts/20260402-plain", undefined],
    ])
    expect(result.totals).toMatchObject({ drafts: 3, holds_instructions: 2 })
    expect(await view(file, JOB)).toMatchObject({
      holds_instructions: true,
      instruction_files: [`${JOB}/.claude`, `${JOB}/unpacked/deep/agents.MD`],
      instruction_files_total: 2,
    })
    expect(await view(file, "drafts/.cursor")).toMatchObject({
      instruction_files: ["drafts/.cursor"],
      instruction_files_total: 1,
    })
    expect(await view(file, "drafts/20260402-plain")).not.toHaveProperty("holds_instructions")
  })

  test("lists a link of a system file's name", async () => {
    const { root, file } = await draftsDesk(["drafts"])
    await symlink("../Projects", join(root, "drafts/.DS_Store"))
    expect(pathsOf(await list(file, { no_project: true }))).toEqual(["drafts/.DS_Store"])
    expect(await view(file, "drafts/.DS_Store")).toMatchObject({ kind: "link", misnamed: true })
  })
})

describe("desk_draft_read on a time beyond a date", () => {
  test("gives the nearest time a date holds", () => {
    expect(isoTime(0)).toBe("1970-01-01T00:00:00.000Z")
    expect(isoTime(1e300)).toBe("+275760-09-13T00:00:00.000Z")
    expect(isoTime(-Infinity)).toBe("-271821-04-20T00:00:00.000Z")
  })

  test("views a draft with a file from far in the future, as the volume took it", async () => {
    const { root, file } = await draftsDesk()
    await put(root, `${JOB}/a`, 1)
    await utimes(join(root, JOB, "a"), 1e13, 1e13)
    const stored = (await lstat(join(root, JOB, "a"))).mtimeMs
    expect(stored).toBeGreaterThan(Date.now())
    expect(await view(file, JOB)).toMatchObject({ idle_days: 0, changed: isoTime(stored) })
    expect((await list(file)).drafts[0].idle_days).toBe(0)
  })
})
