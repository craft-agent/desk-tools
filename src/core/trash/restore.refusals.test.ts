import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, rename, rm, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders, withMode } from "../layout/load.testing"
import { HIDDEN, namesIn, put, writesDesk } from "../writes/writes.testing"
import { box, boxName, emptyBox, leftoverBox, recordOf } from "./read.testing"
import { bring, reasonsBack, refusedBack } from "./restore.testing"

afterEach(removeTemporaryFolders)

const TRASH = "Projects/Acme/.trash"
const TO = "Projects/Acme/drafts/a.txt"

/** An entry of Acme's trash whose item says it lay at `drafts/a.txt`. */
async function withEntry() {
  const desk = await writesDesk()
  const entry = await box(desk.root, "Projects/Acme", 1, recordOf("drafts/a.txt"))
  return { ...desk, entry }
}

describe("an entry that is judged by its name", () => {
  test("has to be a box in the trash of a home", async () => {
    const { file, entry } = await withEntry()
    const entries = [
      "Projects/Acme/drafts/a.txt",
      TRASH,
      `${TRASH}/other`,
      `${entry}/item`,
      `Projects/Acme/drafts/.trash/${boxName(1)}`,
      `.trash`,
      `elsewhere/.trash/${boxName(1)}`,
      `inbox/a/.trash/${boxName(1)}`,
    ]
    expect(
      await reasonsBack(
        file,
        entries.map((one) => ({ entry: one, to: TO })),
      ),
    ).toEqual(entries.map(() => "out_of_reach"))
    const error = await refusedBack(file, [{ entry: TRASH, to: TO }])
    expect([error.code, error.message]).toEqual([
      "forbidden",
      `"${TRASH}" is out of reach. Give an entry as the list of the trash gives it.`,
    ])
  })

  test("and its to are read as paths", async () => {
    const { file, entry } = await withEntry()
    for (const asked of [
      { entry: `../${entry}`, to: TO },
      { entry: `/${entry}`, to: TO },
      { entry, to: "/etc/passwd" },
      { entry, to: "Projects/Acme/../Ledger" },
    ]) {
      expect((await refusedBack(file, [asked])).code).toBe("invalid_argument")
    }
  })

  test("gives the answer for a hidden project that it gives for one nobody has, at entry and at to", async () => {
    const { root, file, entry } = await withEntry()
    await box(root, `Projects/${HIDDEN}`, 1, recordOf("drafts/a.txt"))
    const answersFor = async (project: string) => {
      const asked = [
        { entry: `Projects/${project}/.trash/${boxName(1)}`, to: TO },
        { entry, to: `Projects/${project}/drafts/a.txt` },
        { entry: TRASH, to: TO },
      ]
      const together = await refusedBack(file, asked)
      const alone = await Promise.all(asked.slice(0, 2).map((one) => refusedBack(file, [one])))
      return JSON.stringify(
        [together, ...alone].map(({ code, message, details }) => [code, message, details]),
      ).replaceAll(project, "X")
    }
    expect(await answersFor(HIDDEN)).toBe(await answersFor("Nobody"))
    expect(await answersFor(HIDDEN)).not.toContain(HIDDEN)
  })

  test("is out of reach in the inbox and at the root where those are hidden, whatever lies there", async () => {
    const { root, file } = await writesDesk()
    await box(root, "inbox", 1, recordOf("a.pdf"))
    const closed = { clearance: "public" }
    const asked = [
      { entry: `inbox/.trash/${boxName(1)}`, to: "inbox/a.pdf" },
      { entry: `inbox/.trash/${boxName(2)}`, to: "inbox/a.pdf" },
      { entry: `.trash/${boxName(1)}`, to: "drafts/a.txt" },
    ]
    expect(await reasonsBack(file, asked, closed)).toEqual(["out_of_reach", "out_of_reach", "out_of_reach"])
  })
})

describe("an entry that is looked at", () => {
  test("has to be there", async () => {
    const { file } = await withEntry()
    const error = await refusedBack(file, [{ entry: `${TRASH}/${boxName(9)}`, to: TO }])
    expect([error.code, error.details]).toEqual(["not_found", { reason: "unknown_item" }])
    const noTrash = [{ entry: `Projects/Ledger/.trash/${boxName(1)}`, to: TO }]
    expect(await reasonsBack(file, noTrash)).toEqual(["unknown_item"])
  })

  test("is reached through folders of their own alone", async () => {
    const { root, file, entry } = await withEntry()
    const asked = [{ entry, to: TO }]
    const reasonWith = async (path: string) => {
      const aside = join(root, "aside")
      await rename(join(root, path), aside)
      await symlink(aside, join(root, path))
      const reasons = await reasonsBack(file, asked)
      await rm(join(root, path))
      await rename(aside, join(root, path))
      return reasons
    }
    expect(await reasonWith(`${entry}/item`)).toEqual(["out_of_reach"])
    expect(await reasonWith(entry)).toEqual(["out_of_reach"])
    expect(await reasonWith(TRASH)).toEqual(["out_of_reach"])
  })

  test("says so where the system does not let the trash be looked into", async () => {
    const { root, file, entry } = await withEntry()
    await withMode(join(root, TRASH), 0o000, async () => {
      expect(await reasonsBack(file, [{ entry, to: TO }])).toEqual(["unreadable"])
    })
  })

  // The system lets root list what nobody else may.
  test.skipIf(process.getuid?.() === 0)("says so where the system does not let what it holds be listed", async () => {
    const { root, file, entry } = await withEntry()
    await withMode(join(root, entry, "item"), 0o000, async () => {
      const error = await refusedBack(file, [{ entry, to: TO }])
      expect([error.code, error.message, error.details]).toEqual([
        "forbidden",
        `There is no permission to look at "${entry}".`,
        { reason: "unreadable" },
      ])
    })
  })

  test("needs a record that can be read, and an item that may be moved", async () => {
    const { root, file } = await writesDesk()
    const entries = [
      await box(root, "Projects/Acme", 1, "not json"),
      await box(root, "Projects/Acme", 2, recordOf("drafts/b.txt"), { item: false }),
      await box(root, "Projects/Acme", 3, recordOf("drafts/c.txt")),
      await box(root, "Projects/Acme", 4, recordOf("drafts/d.txt", { kind: "folder" })),
      await box(root, "Projects/Acme", 5, recordOf("drafts/e.txt")),
    ]
    await writeFile(join(root, entries[2]!, "stray"), "x")
    await rename(join(root, entries[4]!, "item/e.txt"), join(root, entries[4]!, "item/other.txt"))
    const asked = entries.map((entry) => ({ entry, to: "Projects/Acme/drafts/x" }))
    const error = await refusedBack(file, asked)
    const { refused } = error.details as { refused: { reason: string; message: string }[] }
    expect(refused.map(({ reason }) => reason)).toEqual(entries.map(() => "not_restorable"))
    expect(refused.map(({ message }) => message.replace(/^"[^"]*" /, ""))).toEqual(
      [
        "has no record that can be read, so nobody knows where it lay",
        "holds nothing: a move was interrupted before the item came",
        "holds something that cannot be made out",
        "holds something that cannot be made out",
        "holds something that cannot be made out",
      ].map((why) => `${why}. A person can take it out of the trash with their own tools.`),
    )
    expect(await namesIn(root, "Projects/Acme")).toEqual([".trash"])
  })

  test("is no leftover and no empty box of a move", async () => {
    const { root, file } = await writesDesk()
    await mkdir(join(root, "Projects/Acme/docs"), { recursive: true })
    await leftoverBox(root, "Projects/Acme", "drafts/moved.txt", "docs/moved.txt")
    const [leftover] = (await namesIn(root, TRASH)).filter((name) => name !== ".gitignore")
    await emptyBox(root, "Projects/Ledger", "drafts/gone.txt")
    const [empty] = (await namesIn(root, "Projects/Ledger/.trash")).filter((name) => name !== ".gitignore")
    const error = await refusedBack(file, [
      { entry: `${TRASH}/${leftover}`, to: "Projects/Acme/drafts/moved.txt" },
      { entry: `Projects/Ledger/.trash/${empty}`, to: "Projects/Ledger/drafts/gone.txt" },
    ])
    const { refused } = error.details as { refused: { message: string }[] }
    expect(refused[0]!.message).toContain("is a leftover")
    expect(refused[1]!.message).toContain("holds nothing")
  })

  test("takes the place its record gives as to, and says which where to is another", async () => {
    const { file, entry } = await withEntry()
    const error = await refusedBack(file, [{ entry, to: "Projects/Acme/drafts/b.txt" }])
    expect([error.code, error.message, error.details]).toEqual([
      "invalid_argument",
      `"${entry}" lay at "${TO}". Give that as to.`,
      { reason: "other_place", to: TO },
    ])
    expect((await refusedBack(file, [{ entry, to: "projects/acme/drafts/a.txt" }])).details).toEqual(error.details)
  })

  test("judges every entry of a stage at once, and nothing moves", async () => {
    const { root, file, entry } = await withEntry()
    await put(root, "Projects/Acme/drafts/keep.txt")
    const asked = [
      { entry, to: TO },
      { entry: `${TRASH}/${boxName(7)}`, to: TO },
      { entry: await box(root, "Projects/Acme", 2, "?"), to: TO },
    ]
    const error = await refusedBack(file, asked)
    expect(error.message).toStartWith("2 of 3 items cannot be moved.")
    expect(await namesIn(root, "Projects/Acme/drafts")).toEqual(["keep.txt"])
  })
})
