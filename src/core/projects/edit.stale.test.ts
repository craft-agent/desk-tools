import { afterEach, describe, expect, test } from "bun:test"
import { chmodSync, renameSync, unlinkSync, utimesSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { openAs } from "../layout/desk.testing"
import { removeTemporaryFolders } from "../layout/load.testing"
import { context } from "./calls.testing"
import { recordToChange } from "./edit-plan"
import { CARD, describeCall, editDesk, execute, HAND, recordText } from "./edit.testing"
import { findKnownProject } from "./find"
import { knownProjects } from "./known"
import { CARDS } from "./known.testing"
import { snapshot } from "./tree.testing"

afterEach(removeTemporaryFolders)

const CALL = { project: "Acme", add_names: ["Yard"] }

const CHANGES: [string, (at: string) => void][] = [
  ["by a byte", (at) => writeFileSync(at, `${HAND} `)],
  ["by its time alone", (at) => utimesSync(at, new Date(), new Date("2020-01-01T00:00:00Z"))],
  ["replaced by one of the same bytes", (at) => (writeFileSync(`${at}~`, HAND), renameSync(`${at}~`, at))],
  ["gone", (at) => unlinkSync(at)],
  ["broken", (at) => writeFileSync(at, "{")],
  ["with another summary", (at) => writeFileSync(at, HAND.replace("The shop", "A shop"))],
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

  test("leaves a call without a prompt to what it finds", async () => {
    const { root, file } = await editDesk()
    writeFileSync(join(root, CARD), "{")
    await expect(execute(file, CALL)).rejects.toMatchObject({ details: { reason: "broken_record" } })
  })

  test("does not make a cancelled call stale", async () => {
    const { file } = await editDesk()
    const described = await describeCall(file, CALL)
    const ctx = { ...context(file), described, signal: AbortSignal.abort() }
    await expect(execute(file, CALL, ctx)).rejects.toMatchObject({ name: "AbortError" })
  })
})

describe("a record that changes between the look at the desk and its reading", () => {
  test.each([
    ["goes", (at: string) => unlinkSync(at), { code: "stale" }],
    ["breaks", (at: string) => writeFileSync(at, "{"), { details: { reason: "broken_record" } }],
  ])("is told where it %s", async (_, change, refusal) => {
    const { root, file } = await editDesk()
    const desk = await openAs(file)
    const projects = await knownProjects(desk)
    change(join(root, CARD))
    const acme = findKnownProject(projects, "Acme")
    await expect(recordToChange(desk, projects, acme)).rejects.toMatchObject(refusal)
  })
})

/** A run during which `change` comes right after the checks and before anything is written. */
function overtaken(file: string, change: () => void) {
  const ctx = {
    ...context(file),
    get described() {
      change()
      return undefined
    },
  }
  return execute(file, CALL, ctx)
}

describe("a record that changes between the checks and the writing", () => {
  test.each(CHANGES)("%s makes the call stale, and nothing is written", async (_, change) => {
    const { root, file } = await editDesk()
    let changed = false
    const run = overtaken(file, () => {
      if (changed) return
      changed = true
      change(join(root, CARD))
    })
    await expect(run).rejects.toMatchObject({ code: "stale" })
    const left = await snapshot(join(root, CARDS, "Projects"))
    expect(Object.keys(left)).not.toContainEqual(expect.stringMatching(/^\.new-/))
    expect(await recordText(root).catch(() => "")).not.toContain("Yard")
  })

  test("keeps the mode that the old file has at the run", async () => {
    const { root, file } = await editDesk()
    await overtaken(file, () => chmodSync(join(root, CARD), 0o640))
    expect((await snapshot(root))[CARD]!.split(" ")[1]).toBe(String(0o100640))
  })
})

describe("two calls at once for one record", () => {
  test("end in one change, the other is stale, and both versions lie somewhere", async () => {
    const { root, file } = await editDesk()
    const calls = ["Yard", "Dock"].map((name) => ({ project: "Acme", add_names: [name] }))
    const approved = await Promise.all(calls.map((call) => describeCall(file, call)))
    const runs = await Promise.allSettled(
      calls.map((call, at) => execute(file, call, { ...context(file), described: approved[at] })),
    )
    expect(runs.map((run) => run.status).sort()).toEqual(["fulfilled", "rejected"])
    expect(runs.flatMap((run) => (run.status === "rejected" ? [run.reason.code] : []))).toEqual(["stale"])
    const names = JSON.parse(await recordText(root)).names as string[]
    expect(names.filter((name) => name === "Yard" || name === "Dock")).toHaveLength(1)
    const trashed = Object.values(await snapshot(join(root, CARDS, ".trash")))
    expect(trashed.filter((entry) => entry.endsWith(HAND))).toHaveLength(1)
  })
})
