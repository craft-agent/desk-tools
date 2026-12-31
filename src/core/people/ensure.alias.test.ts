import { afterEach, describe, expect, test } from "bun:test"
import { removeTemporaryFolders } from "../layout/load.testing"
import { ALIAS_CASES, aliasDesk } from "./alias.testing"
import { describeCall, ensure, records, refused } from "./ensure.testing"

afterEach(removeTemporaryFolders)

const MERGER = { project: "Projects/Merger", roles: ["counsel"], merger_code: 7 }

const BETA = { project: "Projects/Beta", since: 2020 }

const SAME = { person: "lee", names: ["Lee"], projects: [{ project: "Beta" }] }

const NEW = { person: "sam", names: ["Sam"], projects: [{ project: "Merger" }] }

/** What calls on a desk say, its own folder aside and what they say was left out. */
async function said(file: string, root: string) {
  const answers = []
  for (const args of [SAME, NEW]) {
    const described = await describeCall(file, args)
    const { left_out, ...result } = await ensure(file, args)
    answers.push([described.headline, described.facts, described.text, result])
  }
  answers.push(await refused(file, { person: "lee", names: ["Lee"], projects: [{ project: "Merger" }] }))
  return JSON.stringify(answers).replaceAll(root, "<desk>")
}

describe("a recorded path that means something closed, and that a visible record gives as a name", () => {
  test.each(ALIAS_CASES)("is told by nothing where it is $closed, and stays in the file", async (at) => {
    const there = await aliasDesk(
      { lee: { names: ["Lee"], projects: [MERGER, BETA] } },
      at.entries,
      at.folders,
      at.card,
    )
    const gone = await aliasDesk({ lee: { names: ["Lee"], projects: [BETA] } }, at.without, at.withoutFolders)
    const before = (await records(there.root))["lee.json"]
    expect(await said(there.file, there.root)).toBe(await said(gone.file, gone.root))
    expect((await records(there.root))["lee.json"]).toBe(before!)
  })
})
