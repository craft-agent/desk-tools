import { afterEach, describe, expect, spyOn, test } from "bun:test"
import { rename, writeFile } from "node:fs/promises"
import { join } from "node:path"
import * as places from "../items/places"
import { refusal } from "../layout/desk.testing"
import { removeTemporaryFolders } from "../layout/load.testing"
import * as boxes from "../moves/box"
import { ACME, box, discarded, draftsDesk, HIDDEN, list, recordOf, SECRET, withEntryLimit } from "./read.testing"

afterEach(removeTemporaryFolders)

/** A desk on which the hidden project's trash holds nothing, or what a trash can hold. */
async function desk({ secrets }: { secrets: boolean }) {
  const made = await draftsDesk()
  // A time of its own, so that two desks give one answer.
  await box(made.root, "Projects/Acme", 1, recordOf("drafts/x", { discarded: "2026-01-01T00:00:00.000Z" }))
  if (!secrets) return made
  await discarded(made.root, SECRET, "drafts/pitch/a", "secret")
  await box(made.root, SECRET, 1, "broken")
  await writeFile(join(made.root, SECRET, ".trash", "stray"), "x")
  return made
}

/** An answer as text, without what differs between two desks of the tests: their root and their layout file. */
const told = (result: Record<string, any>, file: string) =>
  JSON.stringify({ ...result, root: undefined }).replaceAll(file, "<layout file>")

describe("desk_trash_read and a project that may not be seen", () => {
  test.each([{}, { sort: "name" }, { limit: 1 }, { min_days: 2 }, { no_project: true }, { project: "Acme" }])(
    "gives the same, word for word, whatever lies in its trash (%j)",
    async (args) => {
      const bare = await desk({ secrets: false })
      const full = await desk({ secrets: true })
      const answer = told(await list(bare.file, args), bare.file)
      expect(told(await list(full.file, args), full.file)).toBe(answer)
      expect(answer).not.toContain(HIDDEN)
    },
  )

  test("spends none of what a read may look at on it", async () => {
    const { file } = await desk({ secrets: true })
    await withEntryLimit(1, async () => {
      expect(await list(file)).not.toHaveProperty("limit_reached")
    })
  })

  test("answers for it as for one that nobody has", async () => {
    const { file } = await desk({ secrets: true })
    const answer = async (name: string) =>
      JSON.stringify(await refusal(list(file, { project: name }))).replaceAll(name, "<name>")
    const nobody = await answer("Nobody Has")
    expect(nobody).toContain("unknown_project")
    expect(await answer(HIDDEN)).toBe(nobody)
    expect(await answer(`Projects/${HIDDEN}`)).toBe(await answer("Projects/Nobody Has"))
  })

  /** Exchanges the folder of a project with the hidden one's. */
  async function exchange(root: string): Promise<void> {
    const aside = join(root, "aside")
    await rename(join(root, ACME), aside)
    await rename(join(root, SECRET), join(root, ACME))
    await rename(aside, join(root, SECRET))
  }

  test("tells nothing of it where it takes the place of another before its trash is listed", async () => {
    const { root, file } = await desk({ secrets: true })
    const { readEntries } = places
    let exchanged = false
    // The homes are chosen by now, and the first trash that is listed is the root's.
    const listed = spyOn(places, "readEntries").mockImplementation(async (...given) => {
      if (!exchanged) await exchange(root)
      exchanged = true
      return readEntries(...given)
    })
    try {
      const result = await list(file)
      expect(result).toMatchObject({ entries: [], unread: [`${ACME}/.trash`], unread_total: 1 })
      expect(told(result, file)).not.toContain("pitch")
    } finally {
      listed.mockRestore()
    }
  })

  test("tells nothing of it where it takes the place of another while its boxes are read", async () => {
    const { root, file } = await desk({ secrets: true })
    const { readRecord } = boxes
    let exchanged = false
    const read = spyOn(boxes, "readRecord").mockImplementation(async (...given) => {
      if (!exchanged) await exchange(root)
      exchanged = true
      return readRecord(...given)
    })
    try {
      const result = await list(file)
      expect(result).toMatchObject({ entries: [], unread: [`${ACME}/.trash`], unread_total: 1 })
    } finally {
      read.mockRestore()
    }
  })

  test("shows it where the caller's clearance reaches it", async () => {
    const { file } = await desk({ secrets: true })
    const result = await list(file, { project: HIDDEN }, { clearance: "restricted" })
    expect(result).toMatchObject({ totals: { entries: 1 }, unread_total: 2 })
  })
})
