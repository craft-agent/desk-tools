import { afterEach, describe, expect, test } from "bun:test"
import { removeTemporaryFolders } from "../layout/load.testing"
import { describeCall, ensure, ensureDesk, records, refused } from "./ensure.testing"

afterEach(removeTemporaryFolders)

const HIDDEN = { project: "Vault/Merger", roles: ["counsel"], note: "Quiet.", merger_code: 7 }

const ACME = { project: "Projects/Acme", roles: ["design"] }

const CALL = { person: "lee", names: ["Lee"], projects: [ACME] }

/** What a call on the desk says, its own folder aside. */
async function said(file: string, root: string, args: Record<string, unknown>) {
  const described = await describeCall(file, args)
  const result = await ensure(file, args)
  return JSON.stringify([described.headline, described.facts, described.text, result]).replaceAll(root, "<desk>")
}

describe("a project that is closed to the caller", () => {
  test("in a record makes no difference to any answer, and stays in the file", async () => {
    const answers = []
    for (const projects of [[ACME], [HIDDEN, ACME]]) {
      const { root, file } = await ensureDesk({ lee: { names: ["Lee"], projects } })
      const before = await records(root)
      answers.push([await said(file, root, CALL), await refused(file, { ...CALL, names: ["L"] })])
      expect(await records(root)).toEqual(before)
    }
    expect(answers[1]).toEqual(answers[0]!)
    expect(answers[0]![0]).not.toContain("Merger")
  })

  test("gives the answer no unknown key and no place, before and after one that is shown", async () => {
    const shown = { ...ACME, since: 2020 }
    const { file } = await ensureDesk({ lee: { names: ["Lee"], colour: "green", projects: [HIDDEN, shown, HIDDEN] } })
    const result = await ensure(file, CALL)
    expect(result.person.other_keys).toEqual(["colour", "projects[0].since"])
  })

  test("that a call names is one that nobody has", async () => {
    const { file } = await ensureDesk()
    const hidden = await refused(file, { ...CALL, projects: [{ project: "Vault/Merger" }] })
    const nobody = await refused(file, { ...CALL, projects: [{ project: "Vault/Nobody" }] })
    expect(JSON.stringify(hidden).replaceAll("Merger", "Nobody")).toBe(JSON.stringify(nobody))
  })

  test("is recorded by a caller that may see it", async () => {
    const { file } = await ensureDesk()
    const result = await ensure(file, { ...CALL, projects: [{ project: "Merger" }] }, { clearance: "restricted" })
    expect(result.person.projects).toEqual([{ project: "Vault/Merger" }])
  })
})
