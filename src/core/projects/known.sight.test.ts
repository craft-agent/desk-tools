import { afterEach, describe, expect, mock, spyOn, test } from "bun:test"
import { join } from "node:path"
import { AUDIENCES, withinClearance, type Audience } from "../layout/audience"
import { openAs } from "../layout/desk.testing"
import { removeTemporaryFolders } from "../layout/load.testing"
import { knownProjects } from "./known"
import { cardDesk, CARDS, known, leftOutOf, pathsOf } from "./known.testing"
import * as recordModule from "./record"

afterEach(async () => {
  mock.restore()
  await removeTemporaryFolders()
})

/** Every record that is opened from now on, by its path on the desk. */
function openedRecords(root: string): () => string[] {
  const { readRecordFile } = recordModule
  const spy = spyOn(recordModule, "readRecordFile").mockImplementation(async (file, signal) =>
    readRecordFile(file, signal),
  )
  return () => spy.mock.calls.map(([file]) => file.slice(join(root, CARDS).length + 1))
}

type Case = {
  area: Audience
  mark: Audience | undefined
  folder: boolean
  clearance: Audience
  open: "nothing" | "area" | "project"
}

const CASES: Case[] = AUDIENCES.flatMap((clearance) =>
  (["private", "restricted"] as const).flatMap((area) =>
    [undefined, ...AUDIENCES].flatMap((mark) =>
      [true, false].flatMap((folder) =>
        // Only a folder can be named in `open_places`.
        (folder ? (["nothing", "area", "project"] as const) : (["nothing", "area"] as const)).map((open) => ({
          area,
          mark,
          folder,
          clearance,
          open,
        })),
      ),
    ),
  ),
)

describe("who sees a record", () => {
  test("follows the folder, or the mark that means its name, or the area", async () => {
    const places = { nothing: [], area: ["Projects"], project: ["Projects/Merger"] }
    for (const { area, mark, folder, clearance, open } of CASES) {
      const entry = { name: "Merger", ...(mark && { audience: mark }), ...(!folder && { folder: "none" }) }
      const areas = [{ name: "Projects", audience: area, projects: [entry] }]
      const { root, file } = await cardDesk(areas, folder ? ["Projects/Merger"] : ["Projects"], {
        "Projects/Merger": {},
      })
      const opened = openedRecords(root)
      const found = await known(file, { clearance, open_places: places[open] })
      const seen = withinClearance(mark ?? area, clearance) || open !== "nothing"
      const whole = open === "area" || withinClearance(area, clearance)
      const label = JSON.stringify({ area, mark, folder, clearance, open })
      expect([label, pathsOf(found), leftOutOf(found), opened()]).toEqual([
        label,
        seen ? ["Projects/Merger"] : [],
        seen && whole ? [] : ["Projects"],
        seen ? ["Projects/Merger.json"] : [],
      ])
      mock.restore()
      await removeTemporaryFolders()
    }
  })

  test("takes the narrowest of the entries that mean one name", async () => {
    const projects = [
      { name: "Merger", audience: "public", folder: "none" },
      { name: "Vault", audience: "restricted" },
    ]
    const areas = [{ name: "Projects", audience: "public", projects }]
    const { file } = await cardDesk(areas, ["Projects/Vault"], { "Projects/merger": {}, "Projects/VAULT": {} })
    expect(pathsOf(await known(file, { clearance: "public" }))).toEqual(["Projects/merger"])
  })

  test("is the mark of a folder that has a record in another spelling", async () => {
    const entry = { name: "Merger", audience: "restricted" }
    const areas = [{ name: "Projects", projects: [entry] }]
    const { root, file } = await cardDesk(areas, ["Projects/Merger"], { "Projects/MERGER": {} })
    const opened = openedRecords(root)
    const found = await known(file)
    expect([pathsOf(found), leftOutOf(found), opened()]).toEqual([[], ["Projects"], []])
    const all = await known(file, { clearance: "restricted" })
    expect(all.projects.map(({ path, record }) => [path, record?.file])).toEqual([
      ["Projects/Merger", `${CARDS}/Projects/MERGER.json`],
    ])
  })

  test("leaves a folder without a record where the caller sees it and it has none", async () => {
    const { file } = await cardDesk([{ name: "Projects" }], ["Projects/Acme"])
    const [only] = (await known(file)).projects
    expect([only!.path, only!.folder?.name, only!.record]).toEqual(["Projects/Acme", "Acme", undefined])
  })

  test("opens the records of an area that is not there yet as those without folders", async () => {
    const { file } = await cardDesk([{ name: "Projects" }], [], { "Projects/Old Shop": {} })
    expect(pathsOf(await known(file))).toEqual(["Projects/Old Shop"])
  })

  test.each([
    ["a hidden folder", [{ name: "Merger", audience: "restricted" }], ["Projects/Merger"]],
    ["a hidden project without one", [{ name: "Merger", audience: "restricted", folder: "none" }], ["Projects"]],
  ])("leaves out one that no folder and no entry vouches for beside %s", async (_, projects, folders) => {
    const areas = [{ name: "Projects", projects }, { name: "Work" }]
    const records = { "Projects/Old Shop": {}, "Work/Old Shop": {} }
    const { root, file } = await cardDesk(areas, folders, records)
    const opened = openedRecords(root)
    const found = await known(file)
    expect([pathsOf(found), leftOutOf(found), opened()]).toEqual([
      ["Work/Old Shop"],
      ["Projects"],
      ["Work/Old Shop.json"],
    ])
    expect(pathsOf(await known(file, { clearance: "restricted" }))).toContain("Projects/Old Shop")

    const vouched = [{ name: "Projects", projects: [...projects, { name: "Old Shop", folder: "none" }] }]
    const named = await cardDesk(vouched, folders, records)
    expect(pathsOf(await known(named.file))).toEqual(["Projects/Old Shop"])
  })

  test("is worked out once for an open desk", async () => {
    const { root, file } = await cardDesk([{ name: "Projects" }], ["Projects/Acme"], { "Projects/Acme": {} })
    const opened = openedRecords(root)
    const desk = await openAs(file)
    expect(await knownProjects(desk)).toBe(await knownProjects(desk))
    expect(opened()).toEqual(["Projects/Acme.json"])
  })
})
