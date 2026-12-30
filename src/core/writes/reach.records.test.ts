import { afterEach, describe, expect, test } from "bun:test"
import { refusedSort } from "../filing/move.testing"
import { refusedKeep } from "../filing/promote.testing"
import { deskOf, removeTemporaryFolders } from "../layout/load.testing"
import { DRAFTS, put, refused } from "./writes.testing"

afterEach(removeTemporaryFolders)

const FROM = { draft: `${DRAFTS}/job/a.txt`, inbox: "inbox/a.txt" }

const CALLS = {
  desk_trash_add: (file: string, path: string) => refused(file, [path]),
  desk_draft_promote: (file: string, to: string) => refusedKeep(file, [{ from: FROM.draft, to }]),
  desk_inbox_move: (file: string, to: string) => refusedSort(file, [{ from: FROM.inbox, to }]),
}

async function recordsDesk() {
  const areas = [{ name: "Projects", form: { kept: ["docs"] } }]
  const desk = await deskOf(areas, ["Projects/Acme"], { records: { folder: "cards" } })
  for (const path of [FROM.draft, FROM.inbox, "cards/Projects/Acme.json", "other/Projects/Acme.json"]) {
    await put(desk.root, path)
  }
  return desk
}

describe.each(Object.entries(CALLS))("a path into the folder of the records for %s", (_, call) => {
  test.each(["", "/Projects", "/Projects/Acme.json", "/Projects/New.json"])(
    "gets the answer of a folder that the layout does not name: cards%s",
    async (rest) => {
      const { file } = await recordsDesk()
      const told = await call(file, `cards${rest}`)
      const unnamed = await call(file, `other${rest}`)
      expect(told).toMatchObject({ code: "forbidden", details: { reason: "out_of_reach" } })
      expect(JSON.stringify(told).replaceAll("cards", "other")).toBe(JSON.stringify(unnamed))
    },
  )
})
