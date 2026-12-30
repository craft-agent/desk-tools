import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, rm, symlink } from "node:fs/promises"
import { join } from "node:path"
import { refusedSort } from "../filing/move.testing"
import { refusedKeep } from "../filing/promote.testing"
import { openAs, refusal } from "../layout/desk.testing"
import { deskOf, foldsCase, removeTemporaryFolders, temporaryFolder } from "../layout/load.testing"
import { movablesAt } from "./reach"
import { add, DRAFTS, namesIn, put, refused } from "./writes.testing"

const FOLDS_CASE = await foldsCase(await temporaryFolder())

afterEach(removeTemporaryFolders)

const FROM = { draft: `${DRAFTS}/job/a.txt`, inbox: "inbox/a.txt" }

const CALLS = {
  desk_trash_add: (file: string, path: string) => refused(file, [path]),
  desk_draft_promote: (file: string, to: string) => refusedKeep(file, [{ from: FROM.draft, to }]),
  desk_inbox_move: (file: string, to: string) => refusedSort(file, [{ from: FROM.inbox, to }]),
}

async function recordsDesk() {
  const projects = [{ name: "Vault", audience: "restricted" }]
  const areas = [{ name: "Projects", form: { kept: ["docs"] }, projects }]
  const desk = await deskOf(areas, ["Projects/Acme", "Projects/Vault"], { records: { folder: "cards" } })
  const cards = ["Acme", "Vault", "Gone"].map((name) => `cards/Projects/${name}.json`)
  for (const path of [FROM.draft, FROM.inbox, ...cards, "other/Projects/Acme.json"]) await put(desk.root, path)
  return desk
}

const OUT_OF_REACH = [
  "",
  "/Projects",
  "/Projects/a.txt",
  "/Projects/.a.json",
  "/Projects/Acme.json/a",
  "/Nowhere/a.json",
]

describe.each(Object.entries(CALLS))("a path into the folder of the records for %s", (tool, call) => {
  const paths =
    tool === "desk_trash_add" ? OUT_OF_REACH : [...OUT_OF_REACH, "/Projects/Acme.json", "/Projects/New.json"]

  test.each(paths)("gets the answer of a folder that the layout does not name: cards%s", async (rest) => {
    const { file } = await recordsDesk()
    const told = await call(file, `cards${rest}`)
    const unnamed = await call(file, `other${rest}`)
    expect(told).toMatchObject({ code: "forbidden", details: { reason: "out_of_reach" } })
    expect(JSON.stringify(told).replaceAll("cards", "other")).toBe(JSON.stringify(unnamed))
  })
})

describe("the record of a project that a discard names", () => {
  test("is taken by any spelling, and comes back as the disk spells it", async () => {
    const { file } = await recordsDesk()
    const [item] = await movablesAt(await openAs(file), ["cards/Projects/Acme.json"])
    expect([item!.path, item!.from]).toEqual(["cards/Projects/Acme.json", "Projects/Acme.json"])
  })

  test.skipIf(!FOLDS_CASE)("is found under the spelling of the disk on a volume that folds case", async () => {
    const { file } = await recordsDesk()
    const [item] = await movablesAt(await openAs(file), ["cards/projects/ACME.json"])
    expect(item!.path).toBe("cards/Projects/Acme.json")
  })

  test.each(["Vault", "vault", "Gone"])("is not there for one who may not know of it: %s", async (name) => {
    const { root, file } = await recordsDesk()
    const path = `cards/Projects/${name}.json`
    const found = await refused(file, [path])
    expect(found).toEqual({
      code: "not_found",
      message: `There is no item "${path}".`,
      details: { reason: "unknown_item" },
    })
    await rm(join(root, path), { force: true })
    expect(await refused(file, [path])).toEqual(found)
    expect(await namesIn(root, "cards")).toEqual(["Projects"])
  })

  test.each([
    ["the folder of the records", "cards"],
    ["its area", "cards/Projects"],
  ])("is out of reach by way of a link at %s, known or not", async (_, at) => {
    const { root, file } = await recordsDesk()
    await rm(join(root, at), { recursive: true })
    await mkdir(join(root, "elsewhere/Projects"), { recursive: true })
    await symlink(join(root, at === "cards" ? "elsewhere" : "elsewhere/Projects"), join(root, at))
    for (const name of ["Acme", "Vault"]) {
      const found = await refused(file, [`cards/Projects/${name}.json`])
      expect(found.details).toEqual({ reason: "out_of_reach" })
    }
  })

  test.each([
    ["a link", "link", (at: string) => symlink("nowhere", at)],
    ["a folder", "folder", (at: string) => mkdir(at)],
  ])("moves %s of that name as it lies there", async (_, kind, make) => {
    const { root, file } = await recordsDesk()
    await rm(join(root, "cards/Projects/Acme.json"))
    await make(join(root, "cards/Projects/Acme.json"))
    const { discarded } = await add(file, ["cards/Projects/Acme.json"])
    expect(discarded).toMatchObject([{ path: "cards/Projects/Acme.json", kind }])
  })

  test("is refused in the words of an item that is not there beside others, hidden or not", async () => {
    const { file } = await recordsDesk()
    const asked = (name: string) => [FROM.draft, `cards/Projects/${name}.json`, `${DRAFTS}/none`]
    const told = async (name: string) =>
      JSON.stringify(await refusal(movablesAt(await openAs(file), asked(name)))).replaceAll(name, "<name>")
    expect(await told("Vault")).toBe(await told("Nobody"))
    expect(await told("Gone")).toBe(await told("Nobody"))
  })
})
