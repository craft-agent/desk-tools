import { afterEach, describe, expect, test } from "bun:test"
import { chmod, lstat, lutimes, mkdir, readFile, rename, rm, symlink, utimes } from "node:fs/promises"
import { join } from "node:path"
import { gitForm } from "../items/read.testing"
import { removeTemporaryFolders } from "../layout/load.testing"
import { add, DRAFTS, HIDDEN, namesIn, put, writesDesk } from "../writes/writes.testing"
import { discarded } from "./read.testing"
import { bring, fromOf, letGo, stateOf, tool } from "./restore.testing"

afterEach(removeTemporaryFolders)

const PAST = 1_600_000_000

describe("the way there and back", () => {
  test("keeps the bytes, times and modes of a folder and of what lies in it", async () => {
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
    const paths = ["job", "job/sub", "job/sub/a.txt", "job/sub/link"].map((path) => `${DRAFTS}/${path}`)
    const before = await Promise.all(paths.map((path) => stateOf(root, path)))
    const items = await letGo(file, [`${DRAFTS}/job`])

    const result = await bring(file, items)
    expect(result).toEqual({
      root,
      restored: [{ path: `${DRAFTS}/job`, entry: items[0]!.entry, kind: "folder", bytes: 15, files: 2 }],
      totals: { items: 1, files: 2, bytes: 15 },
    })
    expect(tool.output.safeParse(result).success).toBe(true)
    expect(await Promise.all(paths.map((path) => stateOf(root, path)))).toEqual(before)
    expect(await readFile(join(root, `${DRAFTS}/job/sub/a.txt`), "utf8")).toBe("first")
    expect(await namesIn(root, "Projects/Acme/.trash")).toEqual([".gitignore"])
  })

  test("takes a file, a link and an empty folder back as they were", async () => {
    const { root, file } = await writesDesk()
    await put(root, `${DRAFTS}/note.md`, "note")
    await chmod(join(root, `${DRAFTS}/note.md`), 0o600)
    await utimes(join(root, `${DRAFTS}/note.md`), PAST, PAST)
    await symlink("nowhere", join(root, `${DRAFTS}/link`))
    await lutimes(join(root, `${DRAFTS}/link`), PAST, PAST)
    await mkdir(join(root, `${DRAFTS}/bare`))
    const paths = ["note.md", "link", "bare"].map((path) => `${DRAFTS}/${path}`)
    const before = await Promise.all(paths.map((path) => stateOf(root, path)))

    const result = await bring(file, await letGo(file, paths))
    expect(result.restored.map(({ kind }: any) => kind)).toEqual(["file", "link", "folder"])
    expect(await Promise.all(paths.map((path) => stateOf(root, path)))).toEqual(before)
  })

  test("goes into every home: a stray entry, the inbox and the drafts at the root", async () => {
    const { root, file } = await writesDesk()
    await put(root, "Projects/Ledger/stray/a.txt", "stray")
    await put(root, "inbox/scans/a.pdf", "scan")
    await put(root, "inbox/loose.pdf", "loose")
    await gitForm(root, "inbox/clone/.git")
    await put(root, "drafts/job/n.md", "note")
    const paths = ["Projects/Ledger/stray", "inbox/scans/a.pdf", "inbox/loose.pdf", "inbox/clone", "drafts/job"]
    const items = await letGo(file, paths)
    expect(await namesIn(root, "inbox")).toEqual([".trash", "scans"])

    const { restored, errors } = await bring(file, items)
    expect(errors).toBeUndefined()
    expect(restored.map(({ path }: any) => path)).toEqual(paths)
    expect(await namesIn(root, "inbox")).toEqual([".trash", "clone", "loose.pdf", "scans"])
    expect(await readFile(join(root, "inbox/scans/a.pdf"), "utf8")).toBe("scan")
    expect(await readFile(join(root, "drafts/job/n.md"), "utf8")).toBe("note")
    expect(await readFile(join(root, "Projects/Ledger/stray/a.txt"), "utf8")).toBe("stray")
  })

  test("puts a file back into a kept folder, at any depth", async () => {
    const { root, file } = await writesDesk()
    await discarded(root, "Projects/Acme", "docs/deep/er/old.md", "old")
    const [name] = (await namesIn(root, "Projects/Acme/.trash")).filter((entry) => entry !== ".gitignore")
    const entry = `Projects/Acme/.trash/${name}`
    const to = await fromOf(root, entry)
    expect(to).toBe("Projects/Acme/docs/deep/er/old.md")

    await bring(file, [{ entry, to }])
    expect(await readFile(join(root, to), "utf8")).toBe("old")
  })

  test("goes back after its project was renamed, under the new name", async () => {
    const { root, file } = await writesDesk()
    await put(root, `${DRAFTS}/note.md`, "note")
    const [{ entry }] = (await letGo(file, [`${DRAFTS}/note.md`])) as [{ entry: string; to: string }]
    await rename(join(root, "Projects/Acme"), join(root, "Projects/Apex"))
    const moved = entry.replace("Acme", "Apex")

    const result = await bring(file, [{ entry: moved, to: "Projects/Apex/drafts/note.md" }])
    expect(result.restored[0].path).toBe("Projects/Apex/drafts/note.md")
    expect(await readFile(join(root, "Projects/Apex/drafts/note.md"), "utf8")).toBe("note")
  })

  test("makes the folders on the way that are gone, and names them", async () => {
    const { root, file } = await writesDesk()
    await put(root, `${DRAFTS}/job/sub/a.txt`, "a")
    const items = await letGo(file, [`${DRAFTS}/job/sub/a.txt`])
    await rm(join(root, DRAFTS), { recursive: true })

    const { restored } = await bring(file, items)
    expect(restored[0].made).toEqual([DRAFTS, `${DRAFTS}/job`, `${DRAFTS}/job/sub`])
    expect(await readFile(join(root, `${DRAFTS}/job/sub/a.txt`), "utf8")).toBe("a")
  })

  test("makes them for the owner alone in a restricted project", async () => {
    const { root, file } = await writesDesk()
    const open = { clearance: "restricted" }
    const path = `Projects/${HIDDEN}/drafts/job/a.txt`
    await put(root, path)
    const items = await letGo(file, [path], open)
    await rm(join(root, `Projects/${HIDDEN}/drafts`), { recursive: true })

    await bring(file, items, open)
    expect((await lstat(join(root, `Projects/${HIDDEN}/drafts/job`))).mode & 0o777).toBe(0o700)
  })

  test("brings back several items that share a folder that is gone", async () => {
    const { root, file } = await writesDesk()
    await put(root, `${DRAFTS}/job/a.txt`, "a")
    await put(root, `${DRAFTS}/job/b.txt`, "b")
    const items = await letGo(file, [`${DRAFTS}/job/a.txt`, `${DRAFTS}/job/b.txt`])
    await rm(join(root, `${DRAFTS}/job`), { recursive: true })

    const { restored, errors } = await bring(file, items)
    expect(errors).toBeUndefined()
    expect(restored.map(({ made }: any) => made)).toEqual([[`${DRAFTS}/job`], undefined])
    expect(await namesIn(root, `${DRAFTS}/job`)).toEqual(["a.txt", "b.txt"])
  })

  test("takes an entry under another spelling of its project and gives the desk's own", async () => {
    const { root, file } = await writesDesk()
    await put(root, `${DRAFTS}/note.md`)
    const [{ entry, to }] = (await letGo(file, [`${DRAFTS}/note.md`])) as [{ entry: string; to: string }]

    const { restored } = await bring(file, [{ entry: entry.replace("Projects/Acme", "projects/acme"), to }])
    expect(restored[0].entry).toBe(entry)
    expect(await namesIn(root, DRAFTS)).toEqual(["note.md"])
  })

  test("leaves what was let go along with it in the trash", async () => {
    const { root, file } = await writesDesk()
    await put(root, `${DRAFTS}/a.txt`)
    await put(root, `${DRAFTS}/b.txt`)
    const { discarded: gone } = await add(file, [`${DRAFTS}/a.txt`, `${DRAFTS}/b.txt`])

    await bring(file, [{ entry: gone[0].entry, to: gone[0].path }])
    expect(await namesIn(root, DRAFTS)).toEqual(["a.txt"])
    expect(await namesIn(root, `${gone[1].entry}/item`)).toEqual(["b.txt"])
  })
})
