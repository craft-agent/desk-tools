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
  { project: "Vault/Merger" },
]

const ENDED = [
  { project: "Projects/Acme", ended: true },
  { project: "Projects/Beta" },
  { project: "Projects/Old", ended: true },
]

/** A desk on which `Acme`, `Old` without a folder and a closed project are over, and `Beta` has no record. */
async function endedDesk() {
  const desk = await versionDesk({ lee: { names: ["Lee"], projects: PROJECTS } })
  await putCard(desk.root, "Projects/Acme.json", { status: "ended", names: ["Acme Garden Shop"] })
  await putCard(desk.root, "Projects/Old.json", { status: "ended" })
  await putCard(desk.root, "Vault/Merger.json", { status: "ended" })
  return desk
}

describe("a project of a person that is over", () => {
  test.each([{ method: "find", query: "Lee" }, { method: "list" }])("is said to be ended by $method", async (args) => {
    const { file } = await endedDesk()
    const result = await call(file, args)
    expect(result.people[0].projects).toEqual(ENDED)
  })

  test("is said to be ended by a change and by bringing a version back", async () => {
    const { file } = await endedDesk()
    const edited = await editing.call(file, { person: "lee", add_names: ["L"] })
    expect(edited.person.projects).toEqual(ENDED)
    const { entry } = await letGo(file, "lee")
    expect((await bringBack(file, entry)).person.projects).toEqual(ENDED)
  })

  test("is said to be ended for a record that is made, and one that says it already", async () => {
    const { file } = await endedDesk()
    const args = { person: "kim", names: ["Kim"], projects: [{ project: "acme garden shop" }] }
    for (const recorded of [true, false]) {
      const result = await ensuring.call(file, args)
      expect([result.recorded, result.person.projects]).toEqual([recorded, [ENDED[0]]])
    }
  })

  test("is told of to a caller that sees it, and by nothing to another", async () => {
    const { file } = await endedDesk()
    const open = await call(file, { method: "list" }, { clearance: "restricted" })
    expect(open.people[0].projects.at(-1)).toEqual({ project: "Vault/Merger", ended: true })
    expect(JSON.stringify(await call(file, { method: "list" }))).not.toContain("Merger")
  })
})
