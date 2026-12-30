import { afterAll, describe, expect, test } from "bun:test"
import { ageLocks, complaintsOf, faulty, removeDesk, removeDesks, rowsOf, TABLE_TIMEOUT_MS } from "./moves.testing"
import { CASES, deathsOf, harm, illEnded, type Case } from "./trials.testing"

afterAll(removeDesks)

/** Lets the process die after `done` steps, runs the call again, and says what was wrong. */
async function dieAfter(row: Case, done: number, died: () => void): Promise<string[]> {
  const wrong: string[] = []
  const trial = await row.prepare()
  const death = faulty((coming) => coming.nth > done)
  await trial.run(death.disk).catch(() => {})
  if (death.fired > 0) {
    died()
    const say = (text: string) => wrong.push(`${row.move} of ${row.kind}, dead after step ${done}: ${text}`)
    for (const text of await harm(trial)) say(text)
    await ageLocks(trial.root)
    const again = await trial.again().catch((error) => error.message)
    for (const text of await harm(trial)) say(`run again: ${text}`)
    if (again !== "gone") for (const text of await illEnded(trial, again)) say(text)
  }
  await removeDesk(trial)
  return wrong
}

describe("a move whose process dies", () => {
  test(
    "loses nothing at any step, and ends well or finds the item gone when it is run again",
    async () => {
      let rows = 0
      const complaints = await complaintsOf(await rowsOf(CASES, deathsOf), ({ row, done }) =>
        dieAfter(row, done, () => void (rows += 1)),
      )
      expect(complaints).toEqual([])
      expect(rows).toBeGreaterThan(200)
    },
    TABLE_TIMEOUT_MS,
  )
})
