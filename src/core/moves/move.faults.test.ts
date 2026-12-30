import { afterAll, describe, expect, test } from "bun:test"
import { basename, join } from "node:path"
import type { Lie } from "./failures"
import {
  ageLocks,
  allBoxes,
  complaintsOf,
  errorOf,
  failureOf,
  faulty,
  removeDesk,
  removeDesks,
  rowsOf,
  TABLE_TIMEOUT_MS,
  thingsAt,
  type Coming,
} from "./moves.testing"
import { arrived, CASES, harm, illEnded, liesAt, lost, stepsOf, type Case, type Trial } from "./trials.testing"

afterAll(removeDesks)

/** Whether an operation takes an emptied box away, which is the same in every move and swallows every failure. */
const dropsBox = ({ op, path }: Coming) => op === "rmdir" || (op === "unlink" && basename(path) === "record.json")

/** Whether a failed move left the item where it was and `to` as it was. */
async function asBefore(trial: Trial): Promise<string[]> {
  const wrong = []
  if (!(await liesAt(trial.at, trial.item[0]!))) wrong.push("the item is not where it was")
  if (trial.over.length > 0 && !(await liesAt(trial.to!, trial.over[0]!))) wrong.push("what lay at `to` is not there")
  if (trial.over.length === 0 && trial.to && (await thingsAt(trial.to)).length > 0) wrong.push("`to` is taken")
  return wrong
}

/** What is wrong with a move two of whose steps failed: what moved and could not be taken back has to be told. */
async function untold(trial: Trial, error: any): Promise<string[]> {
  const wrong = await harm(trial)
  if (error === undefined) {
    return (await arrived(trial)) ? wrong : [...wrong, "succeeded without the item at its destination"]
  }
  const lies: Lie[] = error.details?.lies ?? []
  const originals = [...trial.item.slice(0, 1), ...trial.over.slice(0, 1)]
  for (const { at } of lies) {
    const there = await Promise.all(originals.map((thing) => liesAt(join(trial.root, at), thing)))
    if (!there.includes(true)) wrong.push(`says a file lies at ${at}, where none does: ${error.message}`)
  }
  for (const [index, thing] of originals.entries()) {
    if (await liesAt(index === 0 ? trial.at : trial.to!, thing)) continue
    const toldAt = await Promise.all(lies.map(({ at }) => liesAt(join(trial.root, at), thing)))
    if (!toldAt.includes(true)) wrong.push(`a file moved without a word: ${error.message}`)
  }
  return wrong
}

describe("a replacement whose old file cannot leave its place", () => {
  test("leaves both files as they were, and no entry in either trash", async () => {
    const row = CASES.find(({ move, kind }) => move === "replace" && kind === "full file")!
    const trial = await row.prepare()
    const fault = faulty((coming) => coming.op === "rename" && coming.path === trial.to)
    expect(await failureOf(trial.run(fault.disk))).toMatchObject({ code: "upstream_error" })
    expect(await asBefore(trial)).toEqual([])
    expect(await allBoxes(trial.root)).toEqual([])
    expect(fault.fired).toBe(1)
    await removeDesk(trial)
  })
})

describe("a move whose step fails", () => {
  /** The operations that give a name, which a move looks for before it takes a failure at its word. */
  const NAMING = new Set(["rename", "link", "symlink"])

  /** A look changes nothing, so failing once it is done comes to the same as failing before. */
  const LOOKS = new Set(["lstat", "readlink", "readdir", "open"])

  /** Fails each step of each case in turn, before it is done or after, and says what was wrong. */
  async function failThroughout(done: boolean) {
    let rows = 0
    const table = await rowsOf(CASES, async (row) => {
      const { ops, first, steps } = await stepsOf(row)
      return ops
        .map((op, index) => ({ row, op, nth: index + 1 }))
        .filter(({ op, nth }) => nth >= first && nth <= steps && !(done && LOOKS.has(op)))
    })
    const complaints = await complaintsOf(table, async ({ row, op, nth }) => {
      const wrong: string[] = []
      const trial = await row.prepare()
      const fault = faulty((coming) => coming.nth === nth, "EIO", done)
      const error = await errorOf(trial.run(fault.disk))
      const say = (text: string) => wrong.push(`${row.move} of ${row.kind}, step ${nth}: ${text}`)
      rows += fault.fired
      for (const text of await harm(trial)) say(text)
      if (error === undefined) {
        if (!(await arrived(trial))) say("succeeded without the item at its destination")
      } else {
        if (done && NAMING.has(op)) say(`failed at a ${op} that was done: ${error.message}`)
        if (error.details?.lies) say(`left something behind: ${error.message}`)
        for (const text of await asBefore(trial)) say(`${text} (${error.message})`)
        await ageLocks(trial.root)
        const again = await trial.again().catch((failed) => failed.message)
        for (const text of [...(await illEnded(trial, again)), ...(await lost(trial))]) say(text)
      }
      await removeDesk(trial)
      return wrong
    })
    expect(complaints).toEqual([])
    expect(rows).toBeGreaterThan(done ? 100 : 200)
  }

  test(
    "takes back the steps before it, at every step, and ends well when it is run again",
    () => failThroughout(false),
    TABLE_TIMEOUT_MS,
  )

  test(
    "goes on where a step that gives a name was done and then answers with an error",
    () => failThroughout(true),
    TABLE_TIMEOUT_MS,
  )

  /** A second failure can hit a step that takes another back. */
  const PAIRED = new Set(["full file", "folder", "relative link"])
  /** What follows a failed step is what takes it back, and is no longer than this. */
  const WINDOW = 9

  /** The operations of a case whose step `first` fails, which are what a second failure can hit. */
  async function after(row: Case, first: number): Promise<Coming[]> {
    const trial = await row.prepare()
    const fault = faulty((coming) => coming.nth === first)
    await errorOf(trial.run(fault.disk))
    await removeDesk(trial)
    return fault.ops.slice(first, first + WINDOW)
  }

  test(
    "says where each file lies when taking a step back fails too",
    async () => {
      let [rows, told] = [0, 0]
      const paired = CASES.filter(({ kind }) => PAIRED.has(kind))
      const table = await rowsOf(paired, async (row) => {
        const { steps, first: from } = await stepsOf(row)
        return Array.from({ length: steps - from + 1 }, (_, index) => ({ row, from, first: from + index }))
      })
      const complaints = await complaintsOf(table, async ({ row, from, first }) => {
        const wrong: string[] = []
        const seconds = (await after(row, first)).filter((coming) => from === 1 || !dropsBox(coming))
        for (const { nth: second } of seconds) {
          const trial = await row.prepare()
          const fault = faulty((coming) => coming.nth === first || coming.nth === second)
          const error = await errorOf(trial.run(fault.disk))
          if (fault.fired === 2) {
            rows += 1
            told += error?.details?.lies?.length ?? 0
            const found = await untold(trial, error)
            wrong.push(...found.map((text) => `${row.move} of ${row.kind}, steps ${first} and ${second}: ${text}`))
          }
          await removeDesk(trial)
        }
        return wrong
      })
      expect(complaints).toEqual([])
      expect(rows).toBeGreaterThan(300)
      expect(told).toBeGreaterThan(0)
    },
    TABLE_TIMEOUT_MS,
  )
})
