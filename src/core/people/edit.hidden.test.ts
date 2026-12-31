import { afterEach, describe, expect, test } from "bun:test"
import { rename } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders } from "../layout/load.testing"
import { putCard } from "../projects/known.testing"
import { describeCall, edit, editDesk, recordText, refused } from "./edit.testing"

afterEach(removeTemporaryFolders)

const HIDDEN = { project: "Vault/Merger", roles: ["counsel"], note: "Quiet.", merger_code: 7 }

const ACME = { project: "Projects/Acme", roles: ["design"] }

const desk = (projects: object[]) => editDesk({ lee: { names: ["Lee"], projects } })

/** What a call on the desk says, its own folder and what is new in every run aside. */
async function said(file: string, root: string, args: Record<string, unknown>) {
  const described = await describeCall(file, args)
  const { replaced, left_out, ...result } = await edit(file, args)
  return JSON.stringify([described.headline, described.facts, described.text, result]).replaceAll(root, "<desk>")
}

const CALLS: Record<string, unknown>[] = [
  { person: "lee", add_names: ["L"] },
  { person: "lee", remove_projects: [{ project: "Acme", roles: ["design"] }] },
  { person: "lee", add_projects: [{ project: "Beta" }] },
  { person: "lee", remove_projects: [ACME], add_projects: [{ project: "Acme", roles: ["lead"] }] },
]

describe("a project of a record that is closed to the caller", () => {
  test.each(CALLS)("is told by nothing, and stays in the file: %j", async (args) => {
    const answers = []
    for (const projects of [[ACME], [HIDDEN, ACME]]) {
      const { root, file } = await desk(projects)
      answers.push(await said(file, root, args))
      const written = JSON.parse(await recordText(root, "lee")).projects ?? []
      expect(written.filter(({ project }: { project: string }) => project === HIDDEN.project)).toEqual(
        projects.length > 1 ? [HIDDEN] : [],
      )
    }
    expect(answers[1]).toEqual(answers[0]!)
    expect(answers[0]).not.toContain("Merger")
    expect(answers[0]).not.toContain("merger_code")
  })

  test("gives the answer no unknown key and no place, before and after one that is shown", async () => {
    const shown = { ...ACME, since: 2020 }
    const { file } = await desk([HIDDEN, shown, HIDDEN])
    const result = await edit(file, { person: "lee", add_projects: [{ project: "Beta" }] })
    expect(result.person.other_keys).toEqual(["projects[0].since"])
  })

  test.each([
    [{ person: "lee", add_projects: [{ project: "Beta", roles: [" x "] }] }],
    [{ person: "lee", add_projects: [{ project: "Acme" }] }],
    [{ person: "lee", add_names: ["Lee"] }],
  ])("is counted in no refusal: %j", async (args) => {
    const answers = []
    for (const projects of [[ACME], [HIDDEN, ACME]]) {
      const { file } = await desk(projects)
      answers.push(await refused(file, args))
    }
    expect(answers[1]).toEqual(answers[0]!)
  })

  test.each(["add_projects", "remove_projects"])("that a call names in %s is one that nobody has", async (field) => {
    const { file } = await desk([HIDDEN, ACME])
    const { roles, note } = HIDDEN
    const call = (project: string) => refused(file, { person: "lee", [field]: [{ project, roles, note }] })
    const hidden = await call("Vault/Merger")
    expect(hidden.details).toMatchObject({ reason: "unknown_project" })
    expect(JSON.stringify(hidden).replaceAll("Merger", "Nobody")).toBe(JSON.stringify(await call("Vault/Nobody")))
  })

  test("can be taken out by a caller that may see it", async () => {
    const { root, file } = await desk([HIDDEN, ACME])
    const remove_projects = [{ project: "Merger", roles: ["counsel"], note: "Quiet." }]
    await edit(file, { person: "lee", remove_projects }, { clearance: "restricted" })
    expect(JSON.parse(await recordText(root, "lee")).projects).toEqual([ACME])
  })
})

describe("a project of a record", () => {
  const LEE = { person: "lee" }

  test("that is gone is taken out by the path that the record gives", async () => {
    const { root, file } = await desk([{ project: "Projects/Old", roles: ["design"] }, ACME])
    const result = await edit(file, { ...LEE, remove_projects: [{ project: "Projects/Old", roles: ["design"] }] })
    expect(result.changed).toEqual(["projects"])
    expect(JSON.parse(await recordText(root, "lee")).projects).toEqual([ACME])
  })

  test("that was renamed is taken out by the name that its record has too, and keeps its path when changed", async () => {
    const old = { project: "Projects/Shed", roles: ["design"] }
    const { root, file } = await desk([old])
    await putCard(root, "Projects/Beta.json", { names: ["Shed"] })
    const change = {
      remove_projects: [{ ...old, project: "Beta" }],
      add_projects: [{ project: "Beta", roles: ["lead"] }],
    }
    const result = await edit(file, { ...LEE, ...change })
    expect(result.person.projects).toEqual([{ project: "Projects/Beta", name: "Shed", roles: ["lead"] }])
    expect(JSON.parse(await recordText(root, "lee")).projects).toEqual([{ project: "Projects/Shed", roles: ["lead"] }])
  })

  test("that lost its folder between two calls can still be taken out", async () => {
    const { root, file } = await desk([ACME, { project: "Projects/Beta" }])
    await rename(join(root, "Projects/Beta"), join(root, "Elsewhere"))
    await edit(file, { ...LEE, remove_projects: [{ project: "Projects/Beta" }] })
    expect(JSON.parse(await recordText(root, "lee")).projects).toEqual([ACME])
  })
})
