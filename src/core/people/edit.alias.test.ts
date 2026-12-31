import { afterEach, describe, expect, test } from "bun:test"
import { removeTemporaryFolders } from "../layout/load.testing"
import { ALIAS_CASES, aliasDesk } from "./alias.testing"
import { describeCall, edit, recordText, refused } from "./edit.testing"

afterEach(removeTemporaryFolders)

const MERGER = { project: "Projects/Merger", roles: ["counsel"], merger_code: 7 }

const BETA = { project: "Projects/Beta", since: 2020 }

/** The name that means something closed, in every argument that takes a project. */
const REFUSED = [
  { person: "lee", remove_projects: [{ project: "Projects/Merger", roles: ["counsel"] }] },
  { person: "lee", remove_projects: [{ project: "Merger", roles: ["counsel"] }] },
  { person: "lee", add_projects: [{ project: "Beta" }] },
]

const CHANGES = [
  { person: "lee", add_projects: [{ project: "Merger", roles: ["design"] }] },
  { person: "lee", remove_projects: [{ project: "Projects/Merger", roles: ["design"] }] },
  { person: "lee", add_names: ["L"] },
]

/** What calls on a desk say, its own folder aside and what is new in every run or says what was left out. */
async function said(file: string, root: string) {
  const answers: unknown[] = []
  for (const args of REFUSED) answers.push(await refused(file, args))
  for (const args of CHANGES) {
    const described = await describeCall(file, args)
    const { replaced, left_out, ...result } = await edit(file, args)
    answers.push([described.headline, described.facts, described.text, result])
  }
  return JSON.stringify(answers).replaceAll(root, "<desk>")
}

describe("a recorded path that means something closed, and that a visible record gives as a name", () => {
  test.each(ALIAS_CASES)("is neither told nor taken out where it is $closed", async (at) => {
    const there = await aliasDesk(
      { lee: { names: ["Lee"], projects: [MERGER, BETA] } },
      at.entries,
      at.folders,
      at.card,
    )
    const gone = await aliasDesk({ lee: { names: ["Lee"], projects: [BETA] } }, at.without, at.withoutFolders)
    expect(await said(there.file, there.root)).toBe(await said(gone.file, gone.root))
    const written = JSON.parse(await recordText(there.root, "lee")).projects
    expect(written).toEqual([MERGER, BETA])
  })
})
