import { afterEach, describe, expect, test } from "bun:test"
import { symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { gitForm } from "../items/read.testing"
import { openAs } from "../layout/desk.testing"
import { foldsCase, makeFolders, removeTemporaryFolders, withMode } from "../layout/load.testing"
import { inboxNamed, movablesAt } from "./reach"
import { HIDDEN, put, refused, writesDesk } from "./writes.testing"

afterEach(removeTemporaryFolders)

const unlessRoot = test.skipIf(process.getuid?.() === 0)

const reached = async (file: string, paths: string[]) => movablesAt(await openAs(file), paths)

const pathsAndFroms = async (file: string, paths: string[]) =>
  (await reached(file, paths)).map(({ path, from, home }) => [path, from, home.trash.path])

const OUT = (path: string) =>
  `"${path}" is out of reach. Give the path of a draft, of something in one, of an inbox item, of an entry that the layout does not know in a project's folder, or of the record of a project.`

describe("what is taken", () => {
  test("a draft, a misnamed one and what lies in one at any depth, in a project and at the root", async () => {
    const { root, file } = await writesDesk()
    await put(root, "Projects/Acme/drafts/20260101-job/a/b/c.txt")
    await put(root, "Projects/Acme/drafts/loose.txt")
    await put(root, "drafts/20260101-root/note.md")
    const paths = [
      "Projects/Acme/drafts/20260101-job",
      "Projects/Acme/drafts/20260101-job/a/b/c.txt",
      "projects/acme/Drafts/loose.txt",
      "drafts/20260101-root",
      "drafts/20260101-root/note.md",
    ]
    expect(await pathsAndFroms(file, paths)).toEqual([
      ["Projects/Acme/drafts/20260101-job", "drafts/20260101-job", "Projects/Acme/.trash"],
      ["Projects/Acme/drafts/20260101-job/a/b/c.txt", "drafts/20260101-job/a/b/c.txt", "Projects/Acme/.trash"],
      ["Projects/Acme/drafts/loose.txt", "drafts/loose.txt", "Projects/Acme/.trash"],
      ["drafts/20260101-root", "drafts/20260101-root", ".trash"],
      ["drafts/20260101-root/note.md", "drafts/20260101-root/note.md", ".trash"],
    ])
  })

  test("an inbox item with or without a source, a repository among them, and a .git of a source", async () => {
    const { root, file } = await writesDesk()
    await put(root, "inbox/loose.pdf")
    await put(root, "inbox/scans/a.pdf")
    await put(root, "inbox/scans/.git")
    await gitForm(root, "inbox/repo/.git")
    const paths = ["inbox/loose.pdf", "inbox/scans/a.pdf", "inbox/scans/.git", "inbox/repo"]
    expect(await pathsAndFroms(file, paths)).toEqual([
      ["inbox/loose.pdf", "loose.pdf", "inbox/.trash"],
      ["inbox/scans/a.pdf", "scans/a.pdf", "inbox/.trash"],
      ["inbox/scans/.git", "scans/.git", "inbox/.trash"],
      ["inbox/repo", "repo", "inbox/.trash"],
    ])
  })

  test("an entry of a project's folder that the layout does not know, a link and a repository among them", async () => {
    const { root, file } = await writesDesk()
    await put(root, "Projects/Acme/stray/deep.txt")
    await gitForm(root, "Projects/Acme/old-clone/.git")
    await symlink("nowhere", join(root, "Projects/Acme/link"))
    const paths = ["Projects/Acme/stray", "Projects/Acme/old-clone", "Projects/Acme/link"]
    expect((await reached(file, paths)).map(({ from }) => from)).toEqual(["stray", "old-clone", "link"])
  })

  test("the last name as the disk holds it, and a link inside a draft as the item", async () => {
    const { root, file } = await writesDesk()
    await put(root, "Projects/Acme/drafts/job/Note.txt")
    await symlink("../..", join(root, "Projects/Acme/drafts/job/up"))
    const spelled = (await foldsCase(root)) ? "Projects/Acme/drafts/JOB/note.TXT" : "Projects/Acme/drafts/job/Note.txt"
    const items = await reached(file, [spelled, "Projects/Acme/drafts/job/up"])
    expect(items.map(({ path }) => path)).toEqual(["Projects/Acme/drafts/job/Note.txt", "Projects/Acme/drafts/job/up"])
  })

  test("something in a draft's folder that is a repository itself", async () => {
    const { root, file } = await writesDesk()
    await gitForm(root, "Projects/Acme/drafts/job/.git")
    await put(root, "Projects/Acme/drafts/job/result.md")
    expect(await reached(file, ["Projects/Acme/drafts/job/result.md"])).toHaveLength(1)
  })
})

describe("what is not taken", () => {
  test.each([
    "Projects",
    "Projects/Acme",
    "Projects/Acme/docs",
    "Projects/Acme/docs/kept.md",
    "Projects/Acme/README.md",
    "Projects/Acme/AGENTS.md",
    "Projects/Acme/drafts",
    "Projects/Acme/.trash",
    "Projects/Acme/.trash/20260101T000000-abcdef",
    "Projects/Acme/.git",
    "Projects/Acme/.GitIgnore",
    "Projects/Acme/.gitattributes",
    "Projects/Acme/.gitmodules",
    "Projects/Acme/stray/below.txt",
    "Projects/Garden/anything",
    "Projects/Acme/drafts/.git",
    "Projects/Acme/drafts/job/.git",
    "Projects/Acme/drafts/job/.GIT/config",
    "Projects/Acme/drafts/job/sub/.git",
    "inbox",
    "inbox/.git",
    "inbox/a/b/c",
    "drafts",
    "AGENTS.md",
    "elsewhere/x",
    "elsewhere",
  ])("%s", async (path) => {
    const { root, file } = await writesDesk()
    await put(root, "Projects/Acme/docs/kept.md")
    await put(root, "Projects/Garden/anything")
    await put(root, "Projects/Acme/drafts/job/a")
    expect(await refused(file, [path])).toMatchObject({
      code: "forbidden",
      message: OUT(path),
      details: { reason: "out_of_reach" },
    })
  })

  test("the trash of the inbox, a source's folder and the inside of a repository", async () => {
    const { root, file } = await writesDesk()
    await put(root, "inbox/.trash/20260101T000000-abcdef/item/a")
    await put(root, "inbox/scans/a.pdf")
    await gitForm(root, "inbox/scans/repo/.git")
    await gitForm(root, "inbox/loose-repo/.git")
    for (const path of [
      "inbox/.trash",
      "inbox/.trash/20260101T000000-abcdef",
      "inbox/scans",
      "inbox/loose-repo/.git",
    ]) {
      expect((await refused(file, [path])).message).toBe(OUT(path))
    }
  })

  test("a source of the inbox whose name means the trash's, which no restore could put back into", async () => {
    const { root, file } = await writesDesk()
    // A folder of its own where the volume keeps case apart, else the trash itself.
    await put(root, "inbox/.TRASH/a")
    for (const path of ["inbox/.TRASH/a", "inbox/.Trash"]) {
      expect((await refused(file, [path])).message).toBe(OUT(path))
    }
    const desk = await openAs(file)
    expect(inboxNamed(desk, ["inbox", ".TRASH", "a"])).toBeUndefined()
    expect(inboxNamed(desk, ["inbox", "scans", ".trash"])).toBeDefined()
  })

  test("a way through a link, and into a repository below a draft", async () => {
    const { root, file } = await writesDesk()
    await put(root, "Projects/Acme/drafts/real/a.txt")
    await symlink("real", join(root, "Projects/Acme/drafts/link"))
    await gitForm(root, "Projects/Acme/drafts/job/repo/.git")
    await gitForm(root, "Projects/Acme/drafts/job/bare")
    await symlink("Projects", join(root, "inbox"))
    for (const folder of ["repo", "worktree"]) await put(root, `Projects/Acme/drafts/job/${folder}/file`)
    await writeFile(join(root, "Projects/Acme/drafts/job/worktree/.git"), "gitdir: /elsewhere/.git/worktrees/x\n")
    for (const path of [
      "Projects/Acme/drafts/link/a.txt",
      "Projects/Acme/drafts/job/repo/file",
      "Projects/Acme/drafts/job/bare/HEAD",
      "Projects/Acme/drafts/job/worktree/file",
      "inbox/Acme/x",
    ]) {
      expect((await refused(file, [path])).message).toBe(OUT(path))
    }
  })

  unlessRoot("what the system does not let it look at, and what could be a repository for all it can see", async () => {
    const { root, file } = await writesDesk()
    const paths = ["Projects/Acme/drafts/job/a.txt", "Projects/Acme/drafts/other/closed/a.txt"]
    for (const path of paths) await put(root, path)
    await withMode(join(root, "Projects/Acme/drafts/job"), 0o600, async () => {
      expect(await refused(file, [paths[0]!])).toMatchObject({ code: "forbidden", details: { reason: "unreadable" } })
    })
    await withMode(join(root, "Projects/Acme/drafts/other/closed"), 0o600, async () => {
      expect((await refused(file, [paths[1]!])).message).toBe(OUT(paths[1]!))
    })
  })

  test("what is not there, and a file that the system keeps", async () => {
    const { root, file } = await writesDesk()
    await put(root, "Projects/Acme/drafts/job/.DS_Store")
    await put(root, "Projects/Acme/drafts/job/a")
    for (const path of [
      "Projects/Acme/drafts/none",
      "Projects/Acme/drafts/job/a/below",
      "Projects/Acme/drafts/job/.DS_Store",
      "inbox/none",
      "inbox/scans/none",
      "Projects/Acme/none",
    ]) {
      expect(await refused(file, [path])).toMatchObject({
        code: "not_found",
        message: `There is no item "${path}".`,
        details: { reason: "unknown_item" },
      })
    }
  })

  test("a path that is none", async () => {
    const { file } = await writesDesk()
    for (const path of ["", "/etc/hosts", "drafts/../x", "drafts//x", "drafts/x\0"]) {
      expect((await refused(file, [path])).code).toBe("invalid_argument")
    }
  })
})

describe("what the caller may not see", () => {
  test("has the answer of what nobody has, also beside other refusals", async () => {
    const { root, file } = await writesDesk()
    await put(root, `Projects/${HIDDEN}/drafts/job/a.txt`)
    for (const rest of ["", "/drafts/job/a.txt", "/drafts/none", "/stray"]) {
      const hidden = await refused(file, [`Projects/${HIDDEN}${rest}`])
      const nobody = await refused(file, [`Projects/Nobody${rest}`])
      expect(JSON.stringify(hidden).replaceAll(HIDDEN, "Nobody")).toBe(JSON.stringify(nobody))
    }
    const beside = (name: string) => refused(file, ["Projects/Acme", `Projects/${name}/drafts/job/a.txt`])
    expect(JSON.stringify(await beside(HIDDEN)).replaceAll(HIDDEN, "Nobody")).toBe(
      JSON.stringify(await beside("Nobody")),
    )
  })

  test("is out of reach where the drafts at the root and the inbox are closed", async () => {
    const { root, file } = await writesDesk()
    await put(root, "drafts/job/a")
    await put(root, "inbox/a")
    const options = { clearance: "public" }
    for (const path of ["drafts/job", "inbox/a", "inbox/none"]) {
      expect((await refused(file, [path], options)).message).toBe(OUT(path))
    }
  })
})

test("nothing is looked at while a path of the call is out of reach", async () => {
  const { root, file } = await writesDesk()
  await makeFolders(root, "Projects/Acme/drafts")
  const found = await refused(file, ["Projects/Acme/drafts/none", "Projects/Acme/docs"])
  expect(found).toMatchObject({ code: "forbidden", message: OUT("Projects/Acme/docs") })
  expect(found.details).not.toHaveProperty("refused")
})

test("every path that a stage refuses is told of at once", async () => {
  const { file } = await writesDesk()
  const paths = ["Projects/Acme/docs", "Projects/Acme/drafts/none", "Projects/Acme/.trash"]
  const found = await refused(file, paths)
  expect(found).toMatchObject({
    code: "forbidden",
    message: `2 of 3 items cannot be moved. The first: ${OUT("Projects/Acme/docs")}`,
    details: {
      reason: "out_of_reach",
      refused: [
        { path: "Projects/Acme/docs", code: "forbidden", reason: "out_of_reach", message: OUT("Projects/Acme/docs") },
        {
          path: "Projects/Acme/.trash",
          code: "forbidden",
          reason: "out_of_reach",
          message: OUT("Projects/Acme/.trash"),
        },
      ],
    },
  })
})
