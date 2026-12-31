import { afterEach, describe, expect, test } from "bun:test"
import { INIT_COMMAND, removeTemporaryFolders } from "../layout/load.testing"
import { writeCalls } from "../projects/calls.testing"
import { putCard } from "../projects/known.testing"
import { personEnsureTool } from "./ensure"
import { call } from "./read.testing"
import { bringBack, editing, letGo, versionDesk } from "./version.testing"

afterEach(removeTemporaryFolders)

const ensuring = writeCalls(personEnsureTool(INIT_COMMAND))

const PROJECTS = [
  { project: "Projects/Acme" },
  { project: "Projects/Beta" },
  { project: "Projects/Old" },
  { project: "Projects/Shed" },
  { project: "Vault/Merger" },
]

const TOLD = [
  { project: "Projects/Acme", name: "Acme Garden Shop", ended: true },
  { project: "Projects/Beta" },
  { project: "Projects/Old", ended: true },
  { project: "Projects/Shed", name: "The Shed" },
]

/**
 * A desk on which `Acme`, `Old` without a folder and a closed project are over,
 * `Beta` has no record and the record of `Old` gives no name.
 */
async function recordedDesk() {
  const desk = await versionDesk({ lee: { names: ["Lee"], projects: PROJECTS } })
  await putCard(desk.root, "Projects/Acme.json", { status: "ended", names: ["Acme Garden Shop", "AGS"] })
  await putCard(desk.root, "Projects/Old.json", { status: "ended" })
  await putCard(desk.root, "Projects/Shed.json", { names: ["The Shed"] })
  await putCard(desk.root, "Vault/Merger.json", { status: "ended", names: ["Big Deal"] })
  return desk
}

describe("what the record of a project of a person says, its name and that it is over", () => {
  test.each([{ method: "find", query: "Lee" }, { method: "list" }])("is told by $method", async (args) => {
    const { file } = await recordedDesk()
    const result = await call(file, args)
    expect(result.people[0].projects).toEqual(TOLD)
  })

  test("is told by a change and by bringing a version back", async () => {
    const { file } = await recordedDesk()
    const edited = await editing.call(file, { person: "lee", add_names: ["L"] })
    expect(edited.person.projects).toEqual(TOLD)
    const { entry } = await letGo(file, "lee")
    expect((await bringBack(file, entry)).person.projects).toEqual(TOLD)
  })

  test("is told of a record that is made, and of one that says it already", async () => {
    const { file } = await recordedDesk()
    const args = { person: "kim", names: ["Kim"], projects: [{ project: "ags" }] }
    for (const recorded of [true, false]) {
      const result = await ensuring.call(file, args)
      expect([result.recorded, result.person.projects]).toEqual([recorded, [TOLD[0]]])
    }
  })

  test("is told to a caller that sees the project, and by nothing to another", async () => {
    const { file } = await recordedDesk()
    const open = await call(file, { method: "list" }, { clearance: "restricted" })
    expect(open.people[0].projects.at(-1)).toEqual({ project: "Vault/Merger", name: "Big Deal", ended: true })
    expect(JSON.stringify(await call(file, { method: "list" }))).not.toMatch(/Merger|Big Deal/)
  })
})
