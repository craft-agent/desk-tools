import { afterEach, describe, expect, test } from "bun:test"
import { chmod, lstat, lutimes, readFile, readlink, symlink, utimes } from "node:fs/promises"
import { join } from "node:path"
import { gitForm } from "../items/read.testing"
import { removeTemporaryFolders } from "../layout/load.testing"
import { add, DRAFTS, HIDDEN, namesIn, put, recordIn, writesDesk } from "../writes/writes.testing"

afterEach(removeTemporaryFolders)

const PAST = 1_600_000_000

const stateOf = async (path: string) => {
  const { mode, mtimeMs, size } = await lstat(path)
  return { mode: mode & 0o777, mtimeMs, size }
}

describe("a discard", () => {
  test("moves a folder with its content, times and modes, and records where it lay", async () => {
    const { root, file } = await writesDesk()
    const job = join(root, `${DRAFTS}/job`)
    await put(root, `${DRAFTS}/job/sub/a.txt`, "first")
    await symlink("../nowhere", join(job, "sub/link"))
    await chmod(join(job, "sub/a.txt"), 0o640)
    await utimes(join(job, "sub/a.txt"), PAST, PAST)
    await lutimes(join(job, "sub/link"), PAST, PAST)
    await chmod(join(job, "sub"), 0o750)
    await utimes(join(job, "sub"), PAST, PAST)
    await utimes(job, PAST, PAST)
    const before = [await stateOf(job), await stateOf(join(job, "sub")), await stateOf(join(job, "sub/a.txt"))]

    const result = await add(file, [`${DRAFTS}/job`])
    const [row] = result.discarded
    expect(result).toEqual({
      root,
      discarded: [{ path: `${DRAFTS}/job`, entry: row.entry, kind: "folder", bytes: 15, files: 2 }],
      totals: { items: 1, files: 2, bytes: 15 },
      to_free_space: `Nothing is freed before a person empties the trash. In a terminal of their own, this command goes through the whole desk, shows what lies in its trashes and asks before it deletes any of it: demo-cli trash empty ${file}`,
    })
    expect(row.entry).toMatch(/^Projects\/Acme\/\.trash\/\d{8}T\d{6}-[a-z0-9]{6}$/)
    expect(await namesIn(root, DRAFTS)).toEqual([])
    const moved = join(root, row.entry, "item/job")
    expect([await stateOf(moved), await stateOf(join(moved, "sub")), await stateOf(join(moved, "sub/a.txt"))]).toEqual(
      before,
    )
    expect(await readFile(join(moved, "sub/a.txt"), "utf8")).toBe("first")
    expect(await readlink(join(moved, "sub/link"))).toBe("../nowhere")
    expect(await recordIn(root, row.entry)).toMatchObject({
      from: "drafts/job",
      kind: "folder",
      bytes: 15,
      files: 2,
      reason: "discarded",
    })
    expect(await readFile(join(root, "Projects/Acme/.trash/.gitignore"), "utf8")).toBe("*\n")
  })

  test("takes a file, a link, a repository and a stray entry, each into the trash of its home", async () => {
    const { root, file } = await writesDesk()
    await put(root, "inbox/scans/a.pdf", "scan")
    await symlink("nowhere", join(root, "inbox/link"))
    await put(root, "drafts/job/n.md", "note")
    await gitForm(root, "Projects/Ledger/clone/.git")
    const paths = ["inbox/scans/a.pdf", "inbox/link", "drafts/job", "Projects/Ledger/clone"]
    const { discarded, totals, errors } = await add(file, paths)
    expect(errors).toBeUndefined()
    expect(discarded.map(({ path, kind }: any) => [path, kind])).toEqual([
      ["inbox/scans/a.pdf", "file"],
      ["inbox/link", "link"],
      ["drafts/job", "folder"],
      ["Projects/Ledger/clone", "folder"],
    ])
    expect(discarded.map(({ entry }: any) => entry.slice(0, entry.lastIndexOf("/")))).toEqual([
      "inbox/.trash",
      "inbox/.trash",
      ".trash",
      "Projects/Ledger/.trash",
    ])
    expect(totals.items).toBe(4)
    expect((await recordIn(root, discarded[0].entry)).from).toBe("scans/a.pdf")
    expect(await readlink(join(root, discarded[1].entry, "item/link"))).toBe("nowhere")
    expect(await namesIn(root, "inbox")).toEqual([".trash", "scans"])
    expect(await namesIn(root, "Projects/Ledger")).toEqual([".trash"])
  })

  test("keeps the trash of a restricted project to its owner", async () => {
    const { root, file } = await writesDesk()
    await put(root, `Projects/${HIDDEN}/drafts/a`)
    await add(file, [`Projects/${HIDDEN}/drafts/a`], { clearance: "restricted" })
    expect((await lstat(join(root, `Projects/${HIDDEN}/.trash`))).mode & 0o777).toBe(0o700)
  })

  test.skipIf(Bun.which("git") === null)("leaves nothing for git to add in a project under it", async () => {
    const { root, file } = await writesDesk()
    const project = join(root, "Projects/Acme")
    await put(root, `${DRAFTS}/note.md`, "note")
    await put(root, "Projects/Acme/README.md", "readme")
    const git = (...args: string[]) => Bun.spawnSync(["git", "-C", project, ...args])
    expect(git("init", "--quiet").exitCode).toBe(0)
    await add(file, [`${DRAFTS}/note.md`])
    expect(git("add", "-A").exitCode).toBe(0)
    expect(git("ls-files").stdout.toString().split("\n").filter(Boolean)).toEqual(["README.md"])
  })
})
