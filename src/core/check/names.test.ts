import { afterEach, describe, expect, test } from "bun:test"
import { symlink } from "node:fs/promises"
import { join } from "node:path"
import { deskOf, removeTemporaryFolders } from "../layout/load.testing"
import { check, placeOf, writeFiles } from "./check.testing"
import { namedProjects } from "./names"

afterEach(removeTemporaryFolders)

const LEDGER = [{ name: "Ledger", path: "Projects/Ledger" }]
const BOOKS = [{ name: "帳簿", path: "Projects/帳簿" }]
const SEEN = { clearance: "restricted" }
const restricted = (line: number, name = "Ledger") => ({ kind: "restricted_name", line, text: `Projects/${name}` })

describe("the name of a restricted project", () => {
  test.each([
    ["on its own", "Ask about Ledger first.", LEDGER],
    ["in a path", "`../Ledger/docs`", LEDGER],
    ["before a Japanese particle", "Ledgerの数字は出さない。", LEDGER],
    ["beside an underscore", "old_Ledger_v2", LEDGER],
    ["in a comment", "<!-- Ledger -->", LEDGER],
    ["without spaces, anywhere", "この帳簿は閉じる。", BOOKS],
  ])("is found %s", (_name, text, projects) => {
    expect(namedProjects(text, projects)).toEqual([{ line: 1, text: projects[0]!.path }])
  })

  test.each([["Ledgers"], ["preLedger"], ["Ledger2"], ["ledger"]])("is no part of %s", (text) => {
    expect(namedProjects(text, LEDGER)).toEqual([])
  })

  test("is told once, at its first line, in every guide that others get", async () => {
    const projects = [{ name: "Ledger", audience: "restricted" }]
    const areas = [{ name: "Projects", projects }, { name: "Home" }]
    const { root, file } = await deskOf(areas, ["Projects/Ledger", "Projects/Acme", "Home/Garden"])
    // Too short to be a passage that the guides would share.
    const text = "Ledger, Ledger.\nLedger.\n"
    const guides = ["AGENTS.md", "Home/AGENTS.md", "Projects/Acme/AGENTS.md", "Projects/Ledger/AGENTS.md"]
    await writeFiles(root, Object.fromEntries(guides.map((path, at) => [path, `${"x\n".repeat(at)}${text}`])))
    const result = await check(file, {}, SEEN)
    expect(result.places.map(({ path }: { path: string }) => path)).toEqual([".", "Projects/Acme", "Home"])
    for (const [place, line] of [
      [".", 1],
      ["Home", 2],
      ["Projects/Acme", 3],
    ] as const) {
      expect(placeOf(result, place).guide_findings).toEqual([restricted(line)])
    }
    expect(placeOf(await check(file, { project: "Acme" }, SEEN), "Projects/Acme").guide_findings).toEqual([
      restricted(3),
    ])
    expect((await check(file, { project: "Ledger" }, SEEN)).places).toEqual([])
    expect((await check(file)).places).toEqual([])
  })

  test("is told in a restricted project's guide that others are handed, but for that project's own", async () => {
    const projects = [
      { name: "Ledger", audience: "restricted" },
      { name: "Vault", audience: "restricted" },
    ]
    const { root, file } = await deskOf(
      [{ name: "Projects", projects }],
      ["Projects/Acme", "Projects/Ledger", "Projects/Vault"],
    )
    await writeFiles(root, { "Projects/Ledger/AGENTS.md": "Ledger.\nVault.\n" })
    await symlink(join(root, "Projects", "Ledger", "AGENTS.md"), join(root, "Projects", "Acme", "AGENTS.md"))
    for (const args of [{}, { project: "Acme" }]) {
      const result = await check(file, args, SEEN)
      const teller = "project" in args ? "Projects/Acme" : "Projects/Ledger"
      expect(result.places.map(({ path }: { path: string }) => path)).toEqual([teller])
      expect(placeOf(result, teller).guide_findings).toEqual([restricted(2, "Vault")])
    }
  })
})
