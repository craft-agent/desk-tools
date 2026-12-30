import { afterEach, describe, expect, test } from "bun:test"
import { removeTemporaryFolders } from "../layout/load.testing"
import { CARDS } from "../projects/known.testing"
import { refused } from "../writes/writes.testing"
import {
  ACME_CARD,
  CARD_TRASH,
  filesBelow,
  HIDDEN_ENTRY,
  hiddenCard,
  HIDING_WAYS,
  hidingDesk,
  SEEN_ENTRY,
  without,
  type HidingWay,
} from "./cards.testing"
import { emptyTrash } from "./empty"
import { find } from "./empty.testing"
import { boxName, list, withEntryLimit } from "./read.testing"
import { refusedBack } from "./restore.testing"

afterEach(removeTemporaryFolders)

type Desk = { root: string; file: string }

/** An answer as text, without what may differ: the root, the layout file and where something was left out. */
function told(result: object, { file }: Desk): string {
  return JSON.stringify({ ...result, root: undefined, left_out: undefined }).replaceAll(file, "<layout file>")
}

/** What a call is answered on a desk with the hidden record and on the same desk without it. */
async function answers(
  way: HidingWay,
  call: (desk: Desk, way: HidingWay) => Promise<object>,
): Promise<[string, string]> {
  const full = await hidingDesk(way, true)
  const bare = await hidingDesk(way, false)
  return [told(await call(full, way), full), told(await call(bare, way), bare)]
}

const NO_ENTRY = `${CARD_TRASH}/${boxName(9)}`
const DRAFT = "Projects/Acme/drafts/a.txt"

/** Calls of several paths or items, one fine, one not there, one hidden, and one out of reach. */
const CALLS: Record<string, (desk: Desk, way: HidingWay) => Promise<object>> = {
  "a restore of its entry": ({ file }, way) => refusedBack(file, [{ entry: HIDDEN_ENTRY, to: hiddenCard(way) }]),
  "a restore beside others": ({ file }, way) =>
    refusedBack(file, [
      { entry: SEEN_ENTRY, to: ACME_CARD, replace: true },
      { entry: NO_ENTRY, to: ACME_CARD },
      { entry: HIDDEN_ENTRY, to: hiddenCard(way) },
    ]),
  "a restore beside one out of reach": ({ file }, way) =>
    refusedBack(file, [
      { entry: HIDDEN_ENTRY, to: hiddenCard(way) },
      { entry: NO_ENTRY, to: ACME_CARD },
      { entry: "Projects/Acme/drafts", to: ACME_CARD },
    ]),
  "a discard of its record": ({ file }, way) => refused(file, [hiddenCard(way)]),
  "a discard beside others": ({ file }, way) => refused(file, [DRAFT, `${DRAFT}.none`, hiddenCard(way)]),
  "a discard beside one out of reach": ({ file }, way) =>
    refused(file, [DRAFT, hiddenCard(way), `${DRAFT}.none`, `${CARDS}/Projects`]),
}

describe.each(HIDING_WAYS)("the record that is hidden by %s", (way) => {
  test.each([{}, { sort: "name" }, { limit: 1 }, { min_days: 2 }, { project: "Acme" }, { no_project: true }])(
    "changes nothing of a list of the trash but left_out (%j)",
    async (args) => {
      const [full, bare] = await answers(way, ({ file }) => list(file, args))
      expect(full).toBe(bare)
      expect(full).not.toContain("Merger")
    },
  )

  test("spends nothing of what a list may look at", async () => {
    await withEntryLimit(1, async () => {
      const [full, bare] = await answers(way, ({ file }) => list(file))
      expect(full).toBe(bare)
    })
  })

  test.each(Object.keys(CALLS))("is not there for %s", async (call) => {
    const [full, bare] = await answers(way, CALLS[call]!)
    expect(full).toBe(bare)
    expect(full).not.toContain("Big Deal")
  })

  test.each([{}, { project: "Acme" }, { olderThan: 1 }])("is not there for emptying (%j)", async (scope) => {
    const [full, bare] = await answers(way, async ({ file }) => {
      const doomed = await find(file, scope)
      const boxes = doomed.homes.flatMap(({ boxes }) => boxes.map(({ entry, from }) => [entry, from]))
      const { unknown, unread, unlisted } = doomed
      return { boxes, unknown, unread, unlisted, emptied: await emptyTrash(doomed) }
    })
    expect(full).toBe(bare)
  })

  test("stays byte for byte when the trash is emptied", async () => {
    const { root, file } = await hidingDesk(way, true)
    const before = await filesBelow(root, CARDS)
    expect((await emptyTrash(await find(file))).items).toBe(1)
    const after = await filesBelow(root, CARDS)
    expect(after).toEqual(without(before, SEEN_ENTRY))
    expect(Object.keys(after)).toContain(`${HIDDEN_ENTRY}/record.json`)
  })
})
