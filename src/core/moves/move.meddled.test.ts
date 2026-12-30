import { afterAll, describe, expect, test } from "bun:test"
import { ACTS, canAct, isNewMoment, judged, meddled, momentsOf, type Meddled } from "./meddling.testing"
import { complaintsOf, removeDesk, removeDesks, rowsOf, TABLE_TIMEOUT_MS } from "./moves.testing"
import { CASES, type Case } from "./trials.testing"

/** How many steps after the first act the second one comes at the latest: an answer is no longer. */
const ANSWER_STEPS = 6

afterAll(removeDesks, TABLE_TIMEOUT_MS)

/** Kinds that no other program can tell from one that is tried: a file from a full one, a link from a relative one. */
const ALIKE = new Set(["empty file", "link to nothing", "link to a folder"])
const TRIED = CASES.filter(({ kind }) => !ALIKE.has(kind))

const known = new Map<Case, ReturnType<typeof momentsOf>>()

/** The moments of a case, found once for both tables. */
function moments(row: Case): ReturnType<typeof momentsOf> {
  const found = known.get(row) ?? momentsOf(row)
  known.set(row, found)
  return found
}

/** The steps after a first act that a second one is worth coming before. */
function answering(once: Meddled, nth: number): number[] {
  // The step right after the first act always differs: the operation it came before has run.
  const last = Math.min(once.ops.length, nth + ANSWER_STEPS)
  const steps = Array.from({ length: Math.max(last - nth, 0) }, (_, index) => nth + 1 + index)
  return steps.filter((step) => step === nth + 1 || isNewMoment(once, step))
}

describe("a move while another program acts", () => {
  test(
    "loses nothing of either, whatever the program does before whatever step",
    async () => {
      let rows = 0
      const acting = TRIED.flatMap((row) => Object.keys(ACTS).map((act) => ({ row, act })))
      const table = await rowsOf(
        acting.filter(({ row, act }) => canAct(act, row)),
        async ({ row, act }) => (await moments(row))(act).map((nth) => ({ row, act, nth })),
      )
      const complaints = await complaintsOf(table, async ({ row, act, nth }) => {
        const run = await meddled(row, [{ act, nth }])
        rows += run.deeds.length
        return judged(row, [{ act, nth }], run)
      })
      expect(complaints).toEqual([])
      expect(rows).toBeGreaterThan(300)
    },
    TABLE_TIMEOUT_MS,
  )

  /**
   * A second act can hit a step that answers the first. Each pair runs with the
   * moves that answer it in a way of their own: a replace gives up the old name
   * as a relocate does, and a restore over a file holds all of a plain restore.
   */
  const OLD_NAME = ["discard", "relocate", "restore over"]
  const TWICE = [
    ["saves over the old name", "writes the old name anew", OLD_NAME],
    ["saves over the old name", "deletes the item", OLD_NAME],
    ["moves the item elsewhere", "writes the old name anew", OLD_NAME],
    ["saves over the old name", "makes a file at the new name", ["relocate", "replace", "restore over"]],
    ["saves over the destination", "writes the old name anew", ["replace", "restore over"]],
  ] as const
  test(
    "loses nothing when the program acts a second time",
    async () => {
      let [rows, kept] = [0, 0]
      const files = CASES.filter(({ kind }) => kind === "full file")
      const pairs = files.flatMap((row) =>
        TWICE.filter(([, , moves]) => (moves as readonly string[]).includes(row.move)).map(([first, second]) => ({
          row,
          first,
          second,
        })),
      )
      const table = await rowsOf(pairs, async (pair) =>
        (await moments(pair.row))(pair.first).map((nth) => ({ ...pair, nth })),
      )
      const complaints = await complaintsOf(table, async ({ row, first, second, nth }) => {
        const wrong: string[] = []
        const once = await meddled(row, [{ act: first, nth }])
        const then = once.deeds.length > 0 ? answering(once, nth) : []
        // The run with the first act alone is one that the table above has judged.
        await removeDesk(once.trial)
        for (const later of then) {
          const plan = [
            { act: first, nth },
            { act: second, nth: later },
          ]
          const run = await meddled(row, plan)
          if (run.deeds.length === 2) rows += 1
          if (run.result?.newer?.includes(".trash/")) kept += 1
          wrong.push(...(await judged(row, plan, run)))
        }
        return wrong
      })
      expect(complaints).toEqual([])
      expect(rows).toBeGreaterThan(200)
      expect(kept).toBeGreaterThan(0)
    },
    TABLE_TIMEOUT_MS,
  )
})
