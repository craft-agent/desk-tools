import { afterEach, describe, expect, test } from "bun:test"
import { chmod, mkdir, readFile, rename, rm, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders } from "../layout/load.testing"
import { answering, DRAFTS, namesIn, put, writesDesk } from "../writes/writes.testing"
import { DOCS, keep, type Asked } from "./promote.testing"

afterEach(removeTemporaryFolders)

const unlessRoot = test.skipIf(process.getuid?.() === 0)

const FROM = "drafts/job/a.txt"

/** Marks a project of a layout file that had no mark of its own. */
async function mark(file: string, name: string, audience: string): Promise<void> {
  const layout = JSON.parse(await readFile(file, "utf8"))
  layout.areas[0].projects.push({ name, audience })
  await writeFile(file, JSON.stringify(layout))
}

type Scene = { root: string; file: string }

/** What happens while a person is asked, what the call is told then, and what was there before it happened. */
const MEANWHILE: Record<
  string,
  {
    before?: (scene: Scene) => Promise<unknown>
    meanwhile: (scene: Scene) => Promise<unknown>
    told: object
    item?: Partial<Asked>
  }
> = {
  "the item changes": {
    meanwhile: ({ root }) => writeFile(join(root, FROM), "other"),
    told: { code: "stale" },
  },
  "a file comes to lie at the destination": {
    meanwhile: ({ root }) => put(root, `${DOCS}/sub/a.txt`, "theirs"),
    told: { code: "invalid_argument", details: { reason: "taken" } },
  },
  "the file that gives way changes": {
    before: ({ root }) => put(root, `${DOCS}/sub/a.txt`, "old"),
    meanwhile: ({ root }) => writeFile(join(root, `${DOCS}/sub/a.txt`), "edited"),
    told: { code: "stale" },
    item: { replace: true },
  },
  "a folder on the way becomes a link": {
    before: ({ root }) => mkdir(join(root, `${DOCS}/sub`), { recursive: true }),
    meanwhile: async ({ root }) => {
      await rm(join(root, `${DOCS}/sub`), { recursive: true })
      await mkdir(join(root, "shelf"))
      await symlink(join(root, "shelf"), join(root, `${DOCS}/sub`))
    },
    told: { code: "forbidden", details: { reason: "out_of_reach" } },
  },
  "another folder takes the project's place": {
    meanwhile: async ({ root }) => {
      await rename(join(root, "Projects/Acme"), join(root, "aside"))
      await mkdir(join(root, "Projects/Acme"))
    },
    told: { code: "stale" },
  },
  "the project gets a wider mark": {
    meanwhile: ({ file }) => mark(file, "Acme", "public"),
    told: { code: "invalid_argument", details: { reason: "wider_audience" } },
  },
}

describe("what changes while a person is asked", () => {
  test.each(Object.entries(MEANWHILE))("moves nothing where %s", async (_, { before, meanwhile, told, item }) => {
    const scene = await writesDesk()
    const { root, file } = scene
    await put(root, FROM, "mine")
    await before?.(scene)
    const confirm = answering(() => meanwhile(scene))
    const call = keep(file, [{ from: FROM, to: `${DOCS}/sub/a.txt`, ...item }], {}, { confirm })
    await expect(call).rejects.toMatchObject(told)
    expect(await namesIn(root, "drafts/job")).toEqual(["a.txt"])
    expect(await namesIn(root, "shelf")).toEqual([])
  })
})

describe("a mark that changes to one with which the call could still run", () => {
  test("stops a call whose question said nothing of a wider audience", async () => {
    const { root, file } = await writesDesk()
    await put(root, `${DRAFTS}/job/a.txt`)
    const item = { from: `${DRAFTS}/job/a.txt`, to: "Projects/Ledger/docs/a.txt", wider_audience: "private" }
    const confirm = answering(() => mark(file, "Acme", "restricted"))
    const call = keep(file, [item], { clearance: "restricted" }, { confirm })
    await expect(call).rejects.toMatchObject({
      code: "stale",
      message: "The desk changed while it was read. Call again.",
    })
    expect(await namesIn(root, `${DRAFTS}/job`)).toEqual(["a.txt"])
  })
})

describe("one item that fails on the way", () => {
  unlessRoot("does not hold up the others, and the folders made for it are gone again", async () => {
    const { root, file } = await writesDesk()
    await put(root, "drafts/one/a.txt")
    await put(root, "drafts/two/b.txt")
    const items = [
      { from: "drafts/one/a.txt", to: `${DOCS}/for-a/a.txt` },
      { from: "drafts/two/b.txt", to: `${DOCS}/for-b/b.txt` },
    ]
    // The old name cannot be given up, so the engine takes its new name back.
    const confirm = answering(() => chmod(join(root, "drafts/one"), 0o500))
    try {
      const result = await keep(file, items, {}, { confirm })
      expect(result.promoted).toMatchObject([{ from: "drafts/two/b.txt", made: [DOCS, `${DOCS}/for-b`] }])
      expect(result.totals).toEqual({ items: 1, files: 1, bytes: 1 })
      expect(result.left_in_drafts).toEqual([{ draft: "drafts/two", files: 0, bytes: 0 }])
      expect(Object.keys(result.errors)).toEqual(["drafts/one/a.txt"])
      expect(result.errors["drafts/one/a.txt"]).toStartWith("forbidden: ")
    } finally {
      await chmod(join(root, "drafts/one"), 0o700)
    }
    expect(await namesIn(root, DOCS)).toEqual(["for-b"])
    expect(await namesIn(root, "drafts/one")).toEqual(["a.txt"])
  })
})
