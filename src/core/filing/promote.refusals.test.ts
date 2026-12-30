import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, symlink } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders, withMode } from "../layout/load.testing"
import { DRAFTS, namesIn, put, writesDesk } from "../writes/writes.testing"
import { DOCS, keep, reasonsKept, refusedKeep } from "./promote.testing"

afterEach(removeTemporaryFolders)

const unlessRoot = test.skipIf(process.getuid?.() === 0)

const FROM = `${DRAFTS}/job/a.txt`
const TO = `${DOCS}/a.txt`

async function withDraft() {
  const desk = await writesDesk()
  await put(desk.root, FROM, "a")
  return desk
}

/** Puts a thing of a kind at a path of a desk. */
const MAKE = {
  file: (root: string, path: string) => put(root, path, path),
  folder: (root: string, path: string) => mkdir(join(root, path), { recursive: true }),
  link: async (root: string, path: string) => {
    await mkdir(join(root, path, ".."), { recursive: true })
    await symlink("nowhere", join(root, path))
  },
}

describe("a taken name", () => {
  const BY_A_FILE = `"${TO}" is taken by a file. With replace: true that one goes into the trash.`
  const BY_MORE = `"${TO}" is taken. Move what is there first.`

  test.each([
    ["file", "file", BY_A_FILE],
    ["link", "file", BY_MORE],
    ["file", "link", BY_MORE],
    ["file", "folder", BY_MORE],
    ["folder", "file", BY_MORE],
    ["folder", "folder", BY_MORE],
  ] as const)("is refused where a %s meets a %s", async (source, there, message) => {
    const { root, file } = await writesDesk()
    const from = `${DRAFTS}/job/item`
    await MAKE[source](root, from)
    await MAKE[there](root, TO)
    const error = await refusedKeep(file, [{ from, to: TO }])
    expect([error.code, error.message, error.details]).toEqual(["invalid_argument", message, { reason: "taken" }])
  })

  test.each([
    ["link", "file"],
    ["file", "link"],
    ["file", "folder"],
    ["folder", "file"],
    ["folder", "folder"],
  ] as const)("is not had with replace where a %s meets a %s", async (source, there) => {
    const { root, file } = await writesDesk()
    const from = `${DRAFTS}/job/item`
    await MAKE[source](root, from)
    await MAKE[there](root, TO)
    expect((await refusedKeep(file, [{ from, to: TO, replace: true }])).message).toBe(BY_MORE)
    expect(await namesIn(root, `${DRAFTS}/job`)).toEqual(["item"])
  })

  test("is refused with every other one, and nothing moves", async () => {
    const { root, file } = await withDraft()
    await put(root, `${DRAFTS}/job/b.txt`)
    await put(root, `${DRAFTS}/job/c.txt`)
    await put(root, TO)
    await put(root, `${DOCS}/b.txt`)
    const items = ["a.txt", "b.txt", "c.txt"].map((name) => ({ from: `${DRAFTS}/job/${name}`, to: `${DOCS}/${name}` }))
    const error = await refusedKeep(file, items)
    expect(error.message).toStartWith("2 of 3 items cannot be moved.")
    expect((error.details as any).refused.map(({ path }: any) => path)).toEqual([FROM, `${DRAFTS}/job/b.txt`])
    expect(await namesIn(root, `${DRAFTS}/job`)).toEqual(["a.txt", "b.txt", "c.txt"])
  })
})

describe("a call that cannot run", () => {
  const item = { from: FROM, to: TO }

  test("has a project's trash that is no folder of its own", async () => {
    const { root, file } = await withDraft()
    await put(root, "drafts/job/a.txt")
    await mkdir(join(root, "shelf"))
    await symlink(join(root, "shelf"), join(root, "Projects/Acme/.trash"))
    const error = await refusedKeep(file, [{ from: "drafts/job/a.txt", to: TO }])
    expect([error.message, error.details]).toEqual([
      'The trash "Projects/Acme/.trash" is no folder of its own. Move what lies there away, then try again.',
      { reason: "out_of_reach" },
    ])
    expect(await namesIn(root, "shelf")).toEqual([])
  })

  unlessRoot("has a folder to change that may not be written", async () => {
    const { root, file } = await withDraft()
    await mkdir(join(root, DOCS), { recursive: true })
    await withMode(join(root, DOCS), 0o500, async () => {
      expect(await reasonsKept(file, [item])).toEqual(["not_writable"])
    })
  })

  unlessRoot("has a trash of the project that may not be written", async () => {
    const { root, file } = await withDraft()
    await put(root, "drafts/job/a.txt")
    await mkdir(join(root, "Projects/Acme/.trash"))
    await withMode(join(root, "Projects/Acme/.trash"), 0o500, async () => {
      expect(await reasonsKept(file, [{ from: "drafts/job/a.txt", to: TO }])).toEqual(["not_writable"])
    })
  })

  test("has a list that no person can read", async () => {
    const { file } = await withDraft()
    const long = { from: FROM, to: `${DOCS}/${"a".repeat(200)}` }
    expect(await reasonsKept(file, [long], { prompt_max_chars: 300 })).toEqual(["too_many"])
  })

  test("is refused by the gate before anyone is asked", async () => {
    const { root, file } = await withDraft()
    await put(root, TO)
    let asked = false
    const confirm = async () => {
      asked = true
      return true
    }
    await expect(keep(file, [item], {}, { confirm })).rejects.toMatchObject({ details: { reason: "taken" } })
    expect(asked).toBe(false)
  })
})
