import { afterEach, describe, expect, spyOn, test } from "bun:test"
import { rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders, withMode } from "../layout/load.testing"
import * as boxes from "../moves/box"
import { cardDesk, CARDS } from "../projects/known.testing"
import { ACME_CARD, acmeDesk, CARD_TRASH, cardBox } from "./cards.testing"
import { box, boxName, fromsOf, list, withEntryLimit } from "./read.testing"

const ROOT = process.getuid?.() === 0

afterEach(removeTemporaryFolders)

const CLOSED_CARD = "Projects/Vault.json"

describe("desk_trash_read and the records", () => {
  test("shows an entry of a record that the caller sees, from the folder of the records", async () => {
    const { root, file } = await acmeDesk()
    const entry = await cardBox(root, 1, "Projects/Acme.json")
    const result = await list(file)
    expect(result.entries).toMatchObject([{ entry, from: ACME_CARD, reason: "discarded" }])
    expect([result.left_out, result.unread]).toEqual([[], []])
  })

  test("leaves the records out with no_project", async () => {
    const { root, file } = await acmeDesk()
    await cardBox(root, 1, "Projects/Acme.json")
    expect((await list(file, { no_project: true })).entries).toEqual([])
  })

  test("gives with project the entries of that project's record alone", async () => {
    const { root, file } = await acmeDesk()
    await cardBox(root, 1, "Projects/Acme.json")
    await cardBox(root, 2, "Projects/acme.json")
    await box(root, CARDS, 3, "broken")
    await writeFile(join(root, CARD_TRASH, "stray"), "x")
    expect((await list(file, { project: "AGS" })).entries).toHaveLength(2)
    const other = await list(file, { project: "Ledger" })
    expect([other.entries, other.unread, other.left_out]).toEqual([[], [], undefined])
  })

  test("adds the area of a closed entry to left_out, and nothing to the totals", async () => {
    const { root, file } = await acmeDesk()
    await cardBox(root, 1, "Projects/Gone.json")
    expect((await list(file)).left_out).toEqual([])
    const closed = await acmeDesk({ closed: true })
    await cardBox(closed.root, 1, CLOSED_CARD)
    await cardBox(closed.root, 2, "Projects/Gone.json")
    const result = await list(closed.file)
    expect([result.entries, result.totals.entries, result.left_out]).toEqual([[], 0, ["Projects"]])
    expect(result).not.toHaveProperty("to_free_space")
    expect((await list(closed.file, {}, { clearance: "restricted" })).totals.entries).toBe(2)
  })

  test("spends none of what a read may look at on a closed entry", async () => {
    const { root, file } = await acmeDesk({ closed: true })
    await cardBox(root, 1, "Projects/Acme.json")
    for (const nth of [2, 3, 4]) await cardBox(root, nth, CLOSED_CARD)
    await box(root, CARDS, 5, "broken")
    await withEntryLimit(1, async () => {
      const result = await list(file)
      expect(result.entries).toHaveLength(1)
      expect(result).not.toHaveProperty("limit_reached")
    })
  })

  /** Entries whose records give no record's place, and what is in their trash beside them. */
  async function unplaced(closed: boolean) {
    const desk = await acmeDesk({ closed })
    const rows = ["Projects", "Projects/Work/Acme.json", "Projects/Acme/drafts/x"]
    for (const [nth, from] of rows.entries()) await cardBox(desk.root, nth, from)
    await box(desk.root, CARDS, 7, "broken")
    await cardBox(desk.root, 8, "../x")
    await writeFile(join(desk.root, CARD_TRASH, "stray"), "x")
    return { ...desk, rows: rows.map((from) => `${CARDS}/${from}`) }
  }

  test("names what has no record's place to a caller that sees all, as in any trash", async () => {
    const { file, rows } = await unplaced(false)
    const result = await list(file, { sort: "name" })
    expect(fromsOf(result).sort()).toEqual(rows.sort())
    const named = [boxName(7), boxName(8), "stray"].map((name) => `${CARD_TRASH}/${name}`)
    expect(result.unread.sort()).toEqual(named.sort())
  })

  test("names the trash once for any other, whether there is one such thing or many", async () => {
    const many = await unplaced(true)
    const one = await acmeDesk({ closed: true })
    await box(one.root, CARDS, 7, "broken")
    for (const { file } of [many, one]) {
      const result = await list(file)
      expect([result.entries, result.unread, result.unread_total]).toEqual([[], [CARD_TRASH], 1])
    }
  })

  test.each([
    ["a closed area", [{ name: "Projects" }, { name: "Vault", audience: "restricted" }]],
    [
      "a hidden entry without a folder",
      [{ name: "Projects", projects: [{ name: "Merger", audience: "restricted", folder: "none" }] }],
    ],
  ])("counts %s as something that is closed", async (_, areas) => {
    const { root, file } = await cardDesk(areas, ["Projects/Acme"])
    await box(root, CARDS, 1, "broken")
    expect((await list(file)).unread).toEqual([CARD_TRASH])
    expect((await list(file, {}, { clearance: "restricted" })).unread).toEqual([`${CARD_TRASH}/${boxName(1)}`])
  })

  test.skipIf(ROOT)("counts an area that cannot be listed as one that something is closed in", async () => {
    const { root, file } = await acmeDesk()
    await cardBox(root, 1, "Projects/Acme.json")
    await box(root, CARDS, 2, "broken")
    await withMode(join(root, "Projects"), 0o100, async () => {
      const result = await list(file)
      expect([result.entries, result.left_out]).toEqual([[], ["Projects"]])
      expect(result.unread).toContain(CARD_TRASH)
      expect(result.unread).not.toContain(`${CARD_TRASH}/${boxName(2)}`)
    })
  })

  test("says nothing of a box that another call takes away while it is judged", async () => {
    const { root, file } = await acmeDesk({ closed: true })
    const entry = await cardBox(root, 1, "Projects/Acme.json")
    const read = spyOn(boxes, "readRecord").mockImplementation(async () => {
      await rm(join(root, entry), { recursive: true, force: true })
      return undefined
    })
    try {
      const result = await list(file)
      expect([result.entries, result.unread]).toEqual([[], []])
    } finally {
      read.mockRestore()
    }
  })

  test("names the trash once where the read stops in it", async () => {
    const { root, file } = await unplaced(true)
    await cardBox(root, 10, "Projects/Acme.json")
    await cardBox(root, 11, "Projects/Acme.json")
    await withEntryLimit(1, async () => {
      const { unread } = await list(file)
      expect(unread.filter((path: string) => path === CARD_TRASH)).toHaveLength(1)
    })
  })
})
