import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, rm, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { put } from "../drafts/read.testing"
import { gitForm } from "../items/read.testing"
import { foldsCase, makeFolders, removeTemporaryFolders, temporaryFolder, withMode } from "../layout/load.testing"
import { inboxDesk, list, pathsOf, view } from "./read.testing"

afterEach(removeTemporaryFolders)

const FOLDS_CASE = await foldsCase(await temporaryFolder())

const outOfReach = { code: "forbidden", details: { reason: "out_of_reach" } }

const rows = (result: Record<string, any>) => result.items.map(({ path, source, kind }: any) => [path, source, kind])

/** A repository and a bare one directly in the inbox, beside a source. */
async function repositories() {
  const desk = await inboxDesk()
  await gitForm(desk.root, "inbox/cloned/.git")
  await put(desk.root, "inbox/cloned/.git/worktrees/topic/gitdir", 1)
  await put(desk.root, "inbox/cloned/src/a", 1)
  await gitForm(desk.root, "inbox/site.git")
  await put(desk.root, "inbox/mail/letter", 1)
  return desk
}

/** What a sender can make of a `.git` among the letters of a source. */
const SENT: Record<string, (source: string) => Promise<unknown>> = {
  "an empty file": (source) => writeFile(join(source, ".git"), ""),
  "a file with a gitdir line": (source) => writeFile(join(source, ".git"), "gitdir: /elsewhere/.git\n"),
  "a link to what git keeps": (source) => symlink("../cloned/.git", join(source, ".git")),
  "an empty folder": (source) => mkdir(join(source, ".git")),
  "a folder that lacks HEAD": (source) =>
    Promise.all(["objects", "refs"].map((name) => mkdir(join(source, ".git", name), { recursive: true }))),
}

describe("desk_inbox_read on a .git that was sent to a source", () => {
  test.each(Object.entries(SENT))("leaves the source a source, for %s", async (_what, send) => {
    const { root, file } = await repositories()
    await put(root, "inbox/mail/second", 1)
    await send(join(root, "inbox/mail"))
    const all = ["inbox/mail/.git", "inbox/mail/letter", "inbox/mail/second"]
    for (const args of [{ sort: "name" }, { sort: "name", source: "mail" }]) {
      const result = await list(file, args)
      const ofMail = result.items.filter((item: any) => item.source === "mail")
      expect(ofMail.map((item: any) => [item.path, item.holds_instructions])).toEqual([
        [all[0], true],
        [all[1], undefined],
        [all[2], undefined],
      ])
    }
    for (const path of all) expect(await view(file, path)).toMatchObject({ path, source: "mail" })
    await expect(view(file, "inbox/mail")).rejects.toMatchObject(outOfReach)
  })
})

describe("desk_inbox_read on a repository directly in the inbox", () => {
  test("lists it as one loose item, and none of what it holds", async () => {
    const { file } = await repositories()
    const result = await list(file, { sort: "name" })
    expect(rows(result)).toEqual([
      ["inbox/cloned", null, "folder"],
      ["inbox/mail/letter", "mail", "file"],
      ["inbox/site.git", null, "folder"],
    ])
    expect(result.sources.map((entry: any) => [entry.source, entry.items])).toEqual([
      ["mail", 1],
      [null, 2],
    ])
    expect(pathsOf(await list(file, { no_source: true, sort: "name" }))).toEqual(["inbox/cloned", "inbox/site.git"])
    await expect(list(file, { source: "cloned" })).rejects.toMatchObject({
      details: { reason: "unknown_source", sources: ["mail"], sources_total: 1 },
    })
  })

  test("views it by its own path, and nothing below it", async () => {
    const { file } = await repositories()
    expect(await view(file, "inbox/cloned")).toMatchObject({
      source: null,
      kind: "folder",
      files: 3,
      git_ties: [{ path: "inbox/cloned", kind: "has_worktrees" }],
    })
    for (const path of ["inbox/cloned/src", "inbox/cloned/.git", "inbox/cloned/none"]) {
      await expect(view(file, path)).rejects.toMatchObject(outOfReach)
    }
  })

  test("takes no folder for one by a .git deeper in it, and follows no link to a repository", async () => {
    const { root, file } = await inboxDesk()
    await put(root, "inbox/mail/project/.git/HEAD", 1)
    await put(root, "elsewhere/.git/HEAD", 1)
    await symlink("../elsewhere", join(root, "inbox/alias"))
    expect(rows(await list(file, { sort: "name" }))).toEqual([
      ["inbox/alias", null, "link"],
      ["inbox/mail/project", "mail", "folder"],
    ])
    await expect(view(file, "inbox/alias/.git")).rejects.toMatchObject(outOfReach)
  })

  test.skipIf(process.getuid?.() === 0)("takes a folder that cannot be looked into for a source", async () => {
    const { root, file } = await repositories()
    await withMode(join(root, "inbox/cloned"), 0o000, async () => {
      const result = await list(file)
      expect(result).toMatchObject({ unread: ["inbox/cloned"], unread_total: 1 })
      expect(pathsOf(result)).not.toContain("inbox/cloned")
      expect(result.sources.map((entry: any) => entry.source)).not.toContain("cloned")
      await expect(view(file, "inbox/cloned")).rejects.toMatchObject(outOfReach)
    })
  })
})

describe("desk_inbox_read on what git keeps a repository in, directly in the inbox", () => {
  test("lists a bare repository as one loose item, and views it by its own path alone", async () => {
    const { root, file } = await inboxDesk()
    await gitForm(root, "inbox/site.git")
    const result = await list(file)
    expect(rows(result)).toEqual([["inbox/site.git", null, "folder"]])
    expect(result.sources.map((entry: any) => entry.source)).toEqual([null])
    await expect(list(file, { source: "site.git" })).rejects.toMatchObject({ details: { sources: [] } })
    expect(await view(file, "inbox/site.git")).toMatchObject({ source: null, kind: "folder", files: 1 })
    for (const path of ["inbox/site.git/HEAD", "inbox/site.git/objects", "inbox/site.git/none"]) {
      await expect(view(file, path)).rejects.toMatchObject(outOfReach)
    }
  })

  test("takes a folder that lacks a part of that form for a source", async () => {
    const { root, file } = await inboxDesk()
    await makeFolders(root, "inbox/head-folder/HEAD", "inbox/head-folder/objects", "inbox/head-folder/refs")
    await put(root, "inbox/no-refs/HEAD", 1)
    await makeFolders(root, "inbox/no-refs/objects", "inbox/linked-objects/refs", "elsewhere")
    await put(root, "inbox/linked-objects/HEAD", 1)
    await symlink("../../elsewhere", join(root, "inbox/linked-objects/objects"))
    const { sources } = await list(file)
    expect(sources.map((entry: any) => entry.source).sort()).toEqual(["head-folder", "linked-objects", "no-refs"])
    expect(await view(file, "inbox/no-refs/HEAD")).toMatchObject({ source: "no-refs" })
  })

  test("lists the .git of an inbox that is under git as one loose item, whatever it holds", async () => {
    const { root, file } = await inboxDesk()
    await put(root, "inbox/.git/config", 1)
    expect(rows(await list(file))).toEqual([["inbox/.git", null, "folder"]])
    expect(await view(file, "inbox/.git")).toMatchObject({ source: null, files: 1, holds_instructions: true })
    await expect(view(file, "inbox/.git/config")).rejects.toMatchObject(outOfReach)
    await gitForm(root, "inbox/.git")
    expect(rows(await list(file))).toEqual([["inbox/.git", null, "folder"]])
  })
})

describe("desk_inbox_read on the name of the inbox's trash", () => {
  test("lists and views a file or a link of it as a loose item", async () => {
    const { root, file } = await inboxDesk()
    for (const [make, kind] of [
      [() => writeFile(join(root, "inbox/.trash"), "x"), "file"],
      [() => symlink("../elsewhere", join(root, "inbox/.trash")), "link"],
    ] as const) {
      await rm(join(root, "inbox/.trash"), { force: true })
      await make()
      expect(rows(await list(file))).toEqual([["inbox/.trash", null, kind]])
      expect(rows(await list(file, { no_source: true }))).toEqual([["inbox/.trash", null, kind]])
      expect(await view(file, "inbox/.trash")).toMatchObject({ path: "inbox/.trash", source: null, kind })
      await expect(view(file, "inbox/.trash/x")).rejects.toMatchObject(outOfReach)
    }
  })

  test("passes over a folder of it, also one that holds a .git, and views nothing of it", async () => {
    const { root, file } = await inboxDesk()
    await put(root, "inbox/.trash/.git/HEAD", 1)
    await put(root, "inbox/.trash/1/item", 1)
    expect(await list(file)).toMatchObject({ items: [], sources: [], unread: [] })
    for (const path of ["inbox/.trash", "inbox/.trash/1", "inbox/.trash/.git"]) {
      await expect(view(file, path)).rejects.toMatchObject(outOfReach)
    }
  })

  test("takes the name for no item where nothing has it", async () => {
    const { file } = await inboxDesk()
    await expect(view(file, "inbox/.trash")).rejects.toMatchObject({ details: { reason: "unknown_item" } })
  })

  test.skipIf(!FOLDS_CASE)("passes over the folder that the name leads to, however the volume spells it", async () => {
    const { root, file } = await inboxDesk()
    await put(root, "inbox/.TRASH/1/item", 1)
    expect(await list(file)).toMatchObject({ items: [], sources: [], unread: [] })
    for (const path of ["inbox/.TRASH", "inbox/.trash", "inbox/.trash/1"]) {
      await expect(view(file, path)).rejects.toMatchObject(outOfReach)
    }
  })

  test.skipIf(FOLDS_CASE)(
    "takes a folder of the name in another case for a source, with a trash and without",
    async () => {
      const { root, file } = await inboxDesk()
      await put(root, "inbox/.TRASH/letter", 1)
      expect(rows(await list(file))).toEqual([["inbox/.TRASH/letter", ".TRASH", "file"]])
      await put(root, "inbox/.trash/1/item", 1)
      for (const args of [{}, { source: ".trash" }]) {
        expect(rows(await list(file, args))).toEqual([["inbox/.TRASH/letter", ".TRASH", "file"]])
      }
      expect(await view(file, "inbox/.TRASH/letter")).toMatchObject({ source: ".TRASH" })
      for (const path of ["inbox/.TRASH", "inbox/.trash", "inbox/.trash/1"]) {
        await expect(view(file, path)).rejects.toMatchObject(outOfReach)
      }
    },
  )
})
