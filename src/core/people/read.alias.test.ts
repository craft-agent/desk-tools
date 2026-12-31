import { afterEach, describe, expect, test } from "bun:test"
import { removeTemporaryFolders } from "../layout/load.testing"
import { ALIAS_CASES, aliasDesk } from "./alias.testing"
import { find, list, namesOf } from "./read.testing"

afterEach(removeTemporaryFolders)

const MERGER = { project: "Projects/Merger", roles: ["counsel"], note: "Quiet.", merger_code: 7 }

const BETA = { project: "Projects/Beta", since: 2020 }

/** What the reads of a desk say, its own folder aside and what they say was left out. */
async function said(file: string, root: string) {
  const answers = [await find(file, "Lee"), await list(file), await list(file, { project: "Acme" })]
  return JSON.stringify(answers.map(({ left_out, ...rest }) => rest)).replaceAll(root, "<desk>")
}

describe("a recorded path that means something closed, and that a visible record gives as a name", () => {
  test.each(ALIAS_CASES)("is left out where it is $closed, as though it were not recorded", async (at) => {
    const there = await aliasDesk(
      { lee: { names: ["Lee"], projects: [MERGER, BETA] } },
      at.entries,
      at.folders,
      at.card,
    )
    const gone = await aliasDesk({ lee: { names: ["Lee"], projects: [BETA] } }, at.without, at.withoutFolders)
    expect(await said(there.file, there.root)).toBe(await said(gone.file, gone.root))
    const found = await find(there.file, "Lee")
    expect(found.people[0].projects).toEqual([{ project: "Projects/Beta" }])
    expect(namesOf(await list(there.file, { project: "Merger" }))).toEqual([])
    expect(found.left_out).toEqual(["Projects"])
  })

  test("stands for the visible project where nothing closed goes by it", async () => {
    const { file } = await aliasDesk({ lee: { names: ["Lee"], projects: [MERGER] } })
    expect((await find(file, "Lee")).people[0].projects).toEqual([
      { project: "Projects/Acme", name: "Merger", roles: ["counsel"], note: "Quiet." },
    ])
    expect(namesOf(await list(file, { project: "Acme" }))).toEqual(["lee"])
  })

  test("means the visible folder that is spelled so", async () => {
    const { file } = await aliasDesk(
      { lee: { names: ["Lee"], projects: [{ project: "Projects/Merger" }] } },
      [{ name: "Other", audience: "restricted" }],
      ["Projects/Merger", "Projects/Other"],
    )
    expect((await find(file, "Lee")).people[0].projects).toEqual([{ project: "Projects/Merger" }])
  })

  test("means a folder that the caller's settings open, however it is spelled", async () => {
    const { file } = await aliasDesk(
      { lee: { names: ["Lee"], projects: [{ project: "Projects/merger" }] } },
      [
        { name: "Merger", audience: "restricted" },
        { name: "Other", audience: "restricted" },
      ],
      ["Projects/Merger", "Projects/Other"],
    )
    const open = { open_places: ["Projects/Merger"] }
    expect((await find(file, "Lee", {}, open)).people[0].projects).toEqual([{ project: "Projects/Merger" }])
    expect((await find(file, "Lee")).people[0]).not.toHaveProperty("projects")
  })
})
