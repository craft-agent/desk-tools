import { afterEach, describe, expect, test } from "bun:test"
import { writeFile } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders } from "../layout/load.testing"
import { CARDS } from "../projects/known.testing"
import { ACME_CARD, acmeDesk, CARD_TRASH, cardBox, filesBelow, without } from "./cards.testing"
import { emptyTrash } from "./empty"
import { find } from "./empty.testing"
import { box, boxName } from "./read.testing"

afterEach(removeTemporaryFolders)

/** A trash of the records with one entry that the caller sees and three kinds that it does not. */
async function mixed() {
  const desk = await acmeDesk({ closed: true })
  const seen = await cardBox(desk.root, 1, "Projects/Acme.json")
  await cardBox(desk.root, 2, "Projects/Vault.json")
  await cardBox(desk.root, 3, "Projects/Gone.json")
  await box(desk.root, CARDS, 4, "broken")
  await writeFile(join(desk.root, CARD_TRASH, "stray"), "x")
  return { ...desk, seen }
}

describe("trash empty and the records", () => {
  test("shows and deletes what the caller sees, and leaves the rest byte for byte", async () => {
    const { root, file, seen } = await mixed()
    const before = await filesBelow(root, CARDS)
    const doomed = await find(file)
    expect(doomed.homes.map(({ boxes }) => boxes.map(({ entry, from }) => [entry, from]))).toEqual([
      [[seen, ACME_CARD]],
    ])
    expect([doomed.closed, doomed.unread, doomed.unknown]).toEqual([["Projects", CARD_TRASH], [], []])
    expect((await emptyTrash(doomed)).items).toBe(1)
    expect(await filesBelow(root, CARDS)).toEqual(without(before, seen))
  })

  test("takes all of it for a caller that sees all, and names what nobody knows", async () => {
    const { root, file } = await mixed()
    const doomed = await find(file, {}, { clearance: "restricted" })
    expect(doomed.unknown.sort()).toEqual([`${CARD_TRASH}/${boxName(4)}`, `${CARD_TRASH}/stray`])
    expect([doomed.closed, doomed.unread]).toEqual([[], []])
    expect((await emptyTrash(doomed)).items).toBe(3)
    expect(Object.keys(await filesBelow(root, CARD_TRASH))).toEqual([
      `${CARD_TRASH}/${boxName(4)}/item/x`,
      `${CARD_TRASH}/${boxName(4)}/record.json`,
      `${CARD_TRASH}/stray`,
    ])
  })

  test("takes the entries of one project's record with project, and nothing of no project with no_project", async () => {
    const { file, seen } = await mixed()
    const scoped = await find(file, { project: "Acme" })
    expect(scoped.homes.flatMap(({ boxes }) => boxes.map(({ entry }) => entry))).toEqual([seen])
    expect([scoped.closed, scoped.unread, scoped.unknown]).toEqual([[], [], []])
    expect((await find(file, { project: "Ledger" })).homes).toEqual([])
    expect((await find(file, { noProject: true })).homes).toEqual([])
  })
})
