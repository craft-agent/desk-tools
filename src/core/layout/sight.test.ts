import { afterEach, describe, expect, test } from "bun:test"
import { symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { ToolOptions } from "../tool"
import { AUDIENCES, type Audience } from "./audience"
import { openAs, refusal } from "./desk.testing"
import { deskOf, foldsCase, idOf, removeTemporaryFolders } from "./load.testing"

afterEach(removeTemporaryFolders)

/** What each clearance sees, the unset one among them. */
const SEEN: [Audience | undefined, Audience[]][] = [
  [undefined, ["public", "shared", "private"]],
  ["public", ["public"]],
  ["shared", ["public", "shared"]],
  ["private", ["public", "shared", "private"]],
  ["restricted", ["public", "shared", "private", "restricted"]],
]

const settingsOf = (clearance: Audience | undefined): ToolOptions => (clearance === undefined ? {} : { clearance })

describe("readSight with a clearance", () => {
  for (const [clearance, seen] of SEEN) {
    test(`sees ${seen.join(", ")} with ${clearance ?? "none"}`, async () => {
      for (const audience of AUDIENCES) {
        const { file } = await deskOf([{ name: "Home", audience }], [], {
          drafts: { folder: "drafts", audience },
          inbox: { folder: "inbox", audience },
        })
        const { sight, layout } = await openAs(file, settingsOf(clearance))
        const [area] = layout.areas
        const expected = seen.includes(audience)
        expect([sight.drafts, sight.inbox, sight.area(area!), sight.project(area!, "1:1", audience)]).toEqual([
          expected,
          expected,
          expected,
          expected,
        ])
      }
    })
  }

  test("refuses a clearance that is none of the four", async () => {
    const { file } = await deskOf([])
    for (const clearance of ["Private", "all", "", " private"]) {
      expect(await refusal(openAs(file, { clearance }))).toEqual({
        code: "invalid_argument",
        message: `The setting clearance is "${clearance}", which is none of public, shared, private and restricted.`,
        details: undefined,
      })
    }
  })
})

/** A closed desk: everything in it is restricted. */
function closedDesk() {
  const restricted = { audience: "restricted" }
  return deskOf([{ name: "Home", ...restricted }], ["Home/Garden", "Home/Archive"], {
    drafts: { folder: "Drafts", ...restricted },
    inbox: { folder: "Inbox", ...restricted },
  })
}

async function sightOf(places: string[]) {
  const { root, file } = await closedDesk()
  const { sight, layout } = await openAs(file, { open_places: places })
  const area = layout.areas[0]!
  const project = async (name: string) => sight.project(area, await idOf(join(root, "Home", name)), "restricted")
  return {
    area: sight.area(area),
    garden: await project("Garden"),
    archive: await project("Archive"),
    inbox: sight.inbox,
    drafts: sight.drafts,
  }
}

const CLOSED = { area: false, garden: false, archive: false, inbox: false, drafts: false }

describe("readSight with open_places", () => {
  test("opens nothing without it", async () => {
    expect(await sightOf([])).toEqual(CLOSED)
  })

  test("opens every project of an area that is listed", async () => {
    expect(await sightOf(["Home"])).toEqual({ ...CLOSED, area: true, garden: true, archive: true })
  })

  test("opens one project of a closed area and leaves the area closed", async () => {
    expect(await sightOf(["Home/Garden"])).toEqual({ ...CLOSED, garden: true })
  })

  test("opens the inbox and the drafts at the root by their folders' names", async () => {
    expect(await sightOf(["inbox"])).toEqual({ ...CLOSED, inbox: true })
    expect(await sightOf(["drafts", "Home/Garden"])).toEqual({ ...CLOSED, drafts: true, garden: true })
  })

  test("takes an area in any spelling, and a project's folder as the volume finds it", async () => {
    const { root, file } = await closedDesk()
    expect((await sightOf(["HOME", "INBOX"])).inbox).toBe(true)
    if (await foldsCase(root)) {
      expect(await sightOf(["hOmE/gARDEN"])).toEqual({ ...CLOSED, garden: true })
    } else {
      expect((await refusal(openAs(file, { open_places: ["Home/gARDEN"] }))).code).toBe("invalid_argument")
    }
  })

  test("opens an area that the layout names and the disk has not", async () => {
    const { file } = await deskOf([{ name: "Later", audience: "restricted" }])
    const { sight, layout } = await openAs(file, { open_places: ["Later"] })
    expect(sight.area(layout.areas[0]!)).toBe(true)
  })

  test("refuses what is no area, project, inbox or drafts folder of the desk", async () => {
    const { root, file } = await deskOf([{ name: "Home" }], ["Home/Garden", "Home/.hidden", "Other/Acme"])
    await writeFile(join(root, "Home", "notes"), "")
    await symlink(join(root, "Home", "Garden"), join(root, "Home", "linked"))
    const wrong = [
      "Nope",
      "Other",
      "Other/Acme",
      "Home/Nope",
      "Home/Garden/docs",
      "Home/.hidden",
      "Home/..",
      "Home/notes",
      "Home/linked",
      "Home/",
      "/Home",
      "Home//Garden",
      "",
      "inbox/mail",
      ".trash",
      "AGENTS.md",
    ]
    for (const place of wrong) {
      expect(await refusal(openAs(file, { open_places: ["Home", place] }))).toEqual({
        code: "invalid_argument",
        message: `The setting open_places lists "${place}", which is no area, project, inbox or drafts folder of this desk.`,
        details: undefined,
      })
    }
  })
})
