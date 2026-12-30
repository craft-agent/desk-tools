import { afterAll, describe, expect, test } from "bun:test"
import { link, mkdir, rm, rmdir, symlink, writeFile } from "node:fs/promises"
import { dirname, join, relative } from "node:path"
import { contentOf, newBox, readRecord, readyTrash, type Box, type BoxRecord } from "./box"
import { realDisk } from "./disk"
import { restore, restoreOver } from "./move"
import {
  boxesOf,
  discardAt,
  factsOf,
  failureOf,
  file,
  ITEM,
  itemAt,
  makeDesk,
  PLACE,
  removeDesks,
  systemError,
  thingsAt,
  trashOf,
  watched,
} from "./moves.testing"

afterAll(removeDesks)

/** A box with a record, and what puts a name into it or beside it on the desk. */
async function boxOf(reason: BoxRecord["reason"], from = ITEM) {
  const root = await makeDesk()
  const trash = trashOf(root, PLACE)
  await readyTrash(realDisk, trash)
  const box = await newBox(realDisk, trash, { from, kind: "file", bytes: 0, files: 1, reason })
  const inside = (name: string) => join(box.at, name)
  const outside = join(root, "elsewhere/other")
  return { root, box, inside, outside }
}

type Made = Awaited<ReturnType<typeof boxOf>>

async function content(box: Box) {
  const found = await contentOf(realDisk, box, (await readRecord(realDisk, box))!)
  return found.state === "item" || found.state === "leftover"
    ? `${found.state} ${relative(box.at, found.at)}`
    : found.state
}

/** The entry of a box that holds its content as the item, as a restore takes it. */
async function entryIn(box: Box) {
  const found = await contentOf(realDisk, box, (await readRecord(realDisk, box))!)
  if (found.state !== "item") throw new Error(found.state)
  return { box, item: { at: found.at, found: found.look } }
}

type Row = [string, BoxRecord["reason"], (made: Made) => Promise<unknown>, string]

const ROWS: Row[] = [
  ["nothing", "discarded", async () => {}, "empty"],
  ["not even the folder for the item", "discarded", ({ inside }) => rmdir(inside("item")), "empty"],
  ["a file", "discarded", ({ inside }) => file(inside("item/thing")), "item item/thing"],
  [
    "a file with its further name",
    "discarded",
    ({ inside }) => file(inside("item/thing"), inside("second")),
    "item item/thing",
  ],
  [
    "a discarded file with a name outside",
    "discarded",
    ({ inside, outside }) => file(inside("item/thing"), outside),
    "item item/thing",
  ],
  [
    "a replaced file with a name outside",
    "replaced",
    ({ inside, outside }) => file(inside("item/thing"), outside),
    "item item/thing",
  ],
  [
    "a given up file with a name outside",
    "given_up",
    ({ inside, outside }) => file(inside("item/thing"), outside),
    "leftover item/thing",
  ],
  ["a given up file with none", "given_up", ({ inside }) => file(inside("item/thing")), "item item/thing"],
  [
    "a further name alone, of a file outside",
    "discarded",
    ({ inside, outside }) => file(inside("second"), outside),
    "leftover second",
  ],
  ["a further name that is the only one", "discarded", ({ inside }) => file(inside("second")), "item second"],
  [
    "a returned name of a file outside",
    "replaced",
    ({ inside, outside }) => file(inside("returned-aaaaaa/thing"), outside),
    "leftover returned-aaaaaa/thing",
  ],
  [
    "a returned name that is the only one",
    "given_up",
    ({ inside }) => file(inside("returned-bbbbbb/thing")),
    "item returned-bbbbbb/thing",
  ],
  ["a given up link", "given_up", ({ inside }) => symlink("nowhere", inside("item/thing")), "item item/thing"],
  ["a folder", "given_up", ({ inside }) => mkdir(inside("item/thing")), "item item/thing"],
  [
    "a link and one made anew from it",
    "discarded",
    async ({ inside }) => {
      await symlink("far", inside("item/thing"))
      await mkdir(inside("returned-aaaaaa"))
      await symlink("far", inside("returned-aaaaaa/thing"))
    },
    "item item/thing",
  ],
  [
    "two links that lead elsewhere",
    "discarded",
    async ({ inside }) => {
      await symlink("far", inside("item/thing"))
      await mkdir(inside("returned-aaaaaa"))
      await symlink("near", inside("returned-aaaaaa/thing"))
    },
    "unclear",
  ],
  [
    "two files",
    "discarded",
    async ({ inside }) => (await file(inside("item/thing")), await file(inside("returned-aaaaaa/thing"))),
    "unclear",
  ],
  [
    "two files under item",
    "discarded",
    async ({ inside }) => (await file(inside("item/thing")), await file(inside("item/more"))),
    "unclear",
  ],
  ["a name that no move makes", "discarded", ({ inside }) => file(inside("notes")), "unclear"],
  [
    "a file where the folder belongs",
    "discarded",
    async ({ inside }) => (await rmdir(inside("item")), await file(inside("item"))),
    "unclear",
  ],
  [
    "a link where the folder belongs",
    "discarded",
    async ({ inside, root }) => (await rmdir(inside("item")), await symlink(root, inside("item"))),
    "unclear",
  ],
  ["an emptied folder of a returned name", "discarded", ({ inside }) => mkdir(inside("returned-aaaaaa")), "empty"],
  ["a file where such a folder would be", "discarded", ({ inside }) => file(inside("returned-aaaaaa")), "unclear"],
  ["a folder as the further name", "discarded", ({ inside }) => mkdir(inside("second")), "unclear"],
  [
    "what the system leaves",
    "discarded",
    async ({ inside }) => (await file(inside(".DS_Store")), await file(inside("item/.DS_Store"))),
    "empty",
  ],
  [
    "files kept beside its entries",
    "discarded",
    async ({ inside }) => {
      await file(inside("._record.json"))
      await file(inside("._item"))
      await file(inside("item/thing"))
      await file(inside("item/._thing"))
    },
    "item item/thing",
  ],
  ["a file of such a name alone", "discarded", ({ inside }) => file(inside("item/._gone")), "item item/._gone"],
  [
    "files kept beside entries that it made and that are gone",
    "discarded",
    async ({ inside }) => {
      await rmdir(inside("item"))
      for (const name of ["._item", "._second", "._returned-aaaaaa"]) await file(inside(name))
    },
    "empty",
  ],
  ...["._item", "._record.json", "item/._thing"].map((name): Row => {
    const fill = async ({ inside }: Made) => (await file(inside("item/thing")), await mkdir(inside(name)))
    return [`a folder ${name}, which is no file kept beside an entry`, "discarded", fill, "unclear"]
  }),
  ...["._item", "item/._thing"].map((name): Row => {
    const fill = async ({ inside }: Made) => (await file(inside("item/thing")), await symlink("far", inside(name)))
    return [`a link ${name}, which is no file kept beside an entry`, "discarded", fill, "unclear"]
  }),
  ["64 names of a file in a folder", "discarded", ({ inside }) => file(...many(inside, 64)), "item item/n00"],
  ["65 names of a file in a folder", "discarded", ({ inside }) => file(...many(inside, 65)), "unclear"],
]

function many(inside: (name: string) => string, count: number): string[] {
  return Array.from({ length: count }, (_, index) => inside(`item/n${String(index).padStart(2, "0")}`))
}

describe("what a box holds", () => {
  test.each(ROWS)("with %s, %s", async (_, reason, fill, expected) => {
    const made = await boxOf(reason)
    await fill(made)
    expect(await content(made.box)).toBe(expected)
  })

  test("counts a file that the system would leave where the record names it", async () => {
    const made = await boxOf("discarded", "drafts/Thumbs.db")
    await file(made.inside("item/Thumbs.db"))
    expect(await content(made.box)).toBe("item item/Thumbs.db")
  })

  test("is nothing where the box has gone, and unclear where it is no folder", async () => {
    const { box } = await boxOf("discarded")
    const record = (await readRecord(realDisk, box))!
    await rm(box.at, { recursive: true })
    expect(await contentOf(realDisk, box, record)).toEqual({ state: "empty" })
    await writeFile(box.at, "")
    expect(await contentOf(realDisk, box, record)).toEqual({ state: "unclear" })
  })
})

describe("a restore of an item", () => {
  test.each(["restore", "restore over"])(
    "is stale for a %s where the box has become a leftover since it was listed",
    async (move) => {
      const made = await boxOf("given_up")
      await file(made.inside("item/thing"))
      const entry = await entryIn(made.box)
      await link(entry.item.at, made.outside)
      const to = join(made.root, PLACE, ITEM)
      if (move === "restore over") await writeFile(to, "what lies there")
      const before = await thingsAt(made.root)
      const run =
        move === "restore"
          ? restore(realDisk, entry, to)
          : restoreOver(realDisk, entry, await itemAt(to), made.box.trash, factsOf(ITEM))
      expect(await failureOf(run)).toMatchObject({ code: "stale" })
      expect(await thingsAt(made.root)).toEqual(before)
    },
  )

  test("takes a link that lies beside one made anew from it, and both leave the box", async () => {
    const made = await boxOf("discarded")
    await symlink("far", made.inside("item/thing"))
    await mkdir(made.inside("returned-aaaaaa"))
    await symlink("far", made.inside("returned-aaaaaa/thing"))
    const entry = await entryIn(made.box)
    const to = join(made.root, PLACE, ITEM)
    expect(await restore(realDisk, entry, to)).toEqual({})
    expect((await thingsAt(to))[0]).toMatchObject({ kind: "link", target: "far" })
    expect(await boxesOf(made.root, PLACE)).toEqual([])
  })

  test.each([
    "second",
    "returned-aaaaaa/thing",
    "item/thing second",
    "item/thing returned-aaaaaa/thing",
    "returned-aaaaaa/thing returned-bbbbbb/thing",
    "returned-aaaaaa/thing second",
  ])("takes it from %s, and leaves no name of it in the box", async (names) => {
    const made = await boxOf("discarded")
    const inside = names.split(" ").map((name) => made.inside(name))
    await file(...inside)
    const entry = await entryIn(made.box)
    const to = join(made.root, PLACE, ITEM)
    expect(await restore(realDisk, entry, to)).toEqual({})
    expect((await thingsAt(to))[0]).toMatchObject({ content: "words", links: 1 })
    expect(await boxesOf(made.root, PLACE)).toEqual([])
  })
})
