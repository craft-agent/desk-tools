import { afterEach, describe, expect, test } from "bun:test"
import { renameSync, unlinkSync, utimesSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { removeTemporaryFolders } from "../layout/load.testing"
import { context } from "../projects/calls.testing"
import { snapshot } from "../projects/tree.testing"
import { CARD, describeCall, editDesk, execute, HAND, recordText } from "./edit.testing"
import { ROLODEX } from "./read.testing"

afterEach(removeTemporaryFolders)

const CALL = { person: "jane-doe", add_names: ["JD"] }

const CHANGES: [string, (at: string) => void][] = [
  ["by a byte", (at) => writeFileSync(at, `${HAND} `)],
  ["by its time alone", (at) => utimesSync(at, new Date(), new Date("2020-01-01T00:00:00Z"))],
  ["replaced by one of the same bytes", (at) => (writeFileSync(`${at}~`, HAND), renameSync(`${at}~`, at))],
  ["gone", (at) => unlinkSync(at)],
  ["broken", (at) => writeFileSync(at, "{")],
]

describe("a record that changed between the prompt and the run", () => {
  test.each(CHANGES)("%s makes the call stale, and it stays as it was then", async (_, change) => {
    const { root, file } = await editDesk()
    const described = await describeCall(file, CALL)
    change(join(root, CARD))
    const before = await snapshot(root)
    const run = execute(file, CALL, { ...context(file), described })
    await expect(run).rejects.toMatchObject({ code: "stale" })
    expect(await snapshot(root)).toEqual(before)
  })
})

/** A run during which `change` comes right after the checks and before anything is written. */
function overtaken(file: string, change: () => void) {
  let changed = false
  const ctx = {
    ...context(file),
    get described() {
      if (!changed) change()
      changed = true
      return undefined
    },
  }
  return execute(file, CALL, ctx)
}

describe("a record that changes between the checks and the writing", () => {
  test.each(CHANGES)("%s makes the call stale, and nothing is written", async (_, change) => {
    const { root, file } = await editDesk()
    const run = overtaken(file, () => change(join(root, CARD)))
    await expect(run).rejects.toMatchObject({ code: "stale" })
    const left = Object.keys(await snapshot(join(root, ROLODEX)))
    expect(left).not.toContainEqual(expect.stringMatching(/^\.new-/))
    expect(await recordText(root).catch(() => "")).not.toContain('"JD"')
  })

  test("says to look at the person again where another file took the name", async () => {
    const { root, file } = await editDesk()
    const run = overtaken(file, () => writeFileSync(join(root, CARD), `${HAND} `))
    await expect(run).rejects.toThrow("Look at")
  })
})

describe("two calls at once for one record", () => {
  test("end in one change, the other is stale, and both versions lie somewhere", async () => {
    const { root, file } = await editDesk()
    const calls = ["Yard", "Dock"].map((name) => ({ person: "jane-doe", add_names: [name] }))
    const approved = await Promise.all(calls.map((call) => describeCall(file, call)))
    const runs = await Promise.allSettled(
      calls.map((call, at) => execute(file, call, { ...context(file), described: approved[at] })),
    )
    expect(runs.map((run) => run.status).sort()).toEqual(["fulfilled", "rejected"])
    expect(runs.flatMap((run) => (run.status === "rejected" ? [run.reason.code] : []))).toEqual(["stale"])
    const names = JSON.parse(await recordText(root)).names as string[]
    expect(names.filter((name) => name === "Yard" || name === "Dock")).toHaveLength(1)
    const trashed = Object.values(await snapshot(join(root, ROLODEX, ".trash")))
    expect(trashed.filter((entry) => entry.endsWith(HAND))).toHaveLength(1)
  })
})
