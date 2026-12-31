import { afterEach, describe, expect, test } from "bun:test"
import { removeTemporaryFolders } from "../layout/load.testing"
import { bringBack, discarding, editing, letGo, restoring, versionDesk, versions } from "./version.testing"

afterEach(removeTemporaryFolders)

const HIDDEN = { project: "Vault/Merger", roles: ["counsel"], note: "Quiet.", merger_code: 7 }

const ACME = { project: "Projects/Acme", roles: ["design"], since: 2020 }

const desk = (projects: object[]) => versionDesk({ lee: { names: ["Lee"], projects } })

const ofBothDesks = async (said: (file: string) => Promise<unknown>) => {
  const answers = []
  for (const projects of [[ACME], [HIDDEN, ACME]]) {
    const { root, file } = await desk(projects)
    const text = JSON.stringify(await said(file))
      .replaceAll(root, "<desk>")
      .replaceAll(file, "<layout>")
      .replace(/\d{8}T\d{6}-[a-z0-9]{6}/g, "<box>")
      .replace(/\d{4}-\d\d-\d\dT[\d:.]+(Z|[+-]\d\d:\d\d)/g, "<time>")
    answers.push(text)
  }
  return answers
}

/** What a prompt shows, the pins aside, which hold the numbers and times of files. */
const shown = ({ headline, facts, text }: Record<string, any>) => ({ headline, facts, text })

describe("a project that is closed to the caller and stands in a record", () => {
  test("is told by no prompt and no answer of letting it go", async () => {
    const [plain, hidden] = await ofBothDesks(async (file) => [
      shown(await discarding.describeCall(file, { person: "lee" })),
      await letGo(file, "lee"),
      await versions(file),
    ])
    expect(hidden).toBe(plain!)
    expect(hidden).not.toMatch(/merger|counsel|quiet/i)
  })

  test("is told by no prompt and no answer of bringing it back", async () => {
    const [plain, hidden] = await ofBothDesks(async (file) => {
      const { replaced } = await editing.call(file, { person: "lee", add_names: ["L"] })
      const args = { entry: replaced, replace: true }
      return [shown(await restoring.describeCall(file, args)), await bringBack(file, replaced, { replace: true })]
    })
    expect(hidden).toBe(plain!)
    expect(hidden).not.toMatch(/merger|counsel|quiet/i)
    expect(hidden).toContain("projects[0].since")
  })

  test("is told by no refusal", async () => {
    const [plain, hidden] = await ofBothDesks(async (file) => {
      const { entry } = await letGo(file, "lee")
      await bringBack(file, entry)
      const { replaced } = await editing.call(file, { person: "lee", add_names: ["L"] })
      return [await restoring.refused(file, { entry: replaced }), await discarding.refused(file, { person: "nobody" })]
    })
    expect(hidden).toBe(plain!)
  })
})
