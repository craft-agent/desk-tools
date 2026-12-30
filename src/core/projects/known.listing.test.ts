import { afterEach, describe, expect, test } from "bun:test"
import { chmod, mkdir, rm, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { openAs } from "../layout/desk.testing"
import { removeTemporaryFolders, withMode } from "../layout/load.testing"
import { knownProjects } from "./known"
import { cardDesk, CARDS, known, leftOutOf, pathsOf, putCard } from "./known.testing"

const ROOT = process.getuid?.() === 0

afterEach(removeTemporaryFolders)

const AREAS = [{ name: "Projects" }, { name: "Vault", audience: "restricted" }]

const OPENED = [{ name: "Key", audience: "public" }]

/** A desk with a record in the area that is seen and one in the area that is not. */
const twoAreas = (folders: string[] = []) =>
  cardDesk(AREAS, ["Projects", "Vault", ...folders], { "Projects/Acme": {}, "Vault/Key": {} })

const states = async (file: string) =>
  (await known(file, { clearance: "restricted" })).projects.map(({ name, record }) => [name, record?.reading.state])

describe("what counts as a record", () => {
  test("is a plain name and .json, of whatever kind the entry is", async () => {
    const { root, file } = await cardDesk([{ name: "Projects" }], ["Projects"], { "Projects/Acme": {} })
    await mkdir(join(root, CARDS, "Projects", "Folder.json"))
    await symlink(join(root, CARDS, "Projects", "Acme.json"), join(root, CARDS, "Projects", "Link.json"))
    expect(await states(file)).toEqual([
      ["Acme", "there"],
      ["Folder", "broken"],
      ["Link", "broken"],
    ])
    expect((await known(file)).strayIn).toEqual([])
  })

  test("passes over what starts with a dot, the trash's name and the system's files", async () => {
    const changes = { trash: { folder: "bin" } }
    const { root, file } = await cardDesk([{ name: "Projects" }], ["Projects"], {}, changes)
    for (const name of [".git/config", "Projects/.draft.json", "Projects/bin/a", ".DS_Store", "Projects/Thumbs.db"]) {
      await putCard(root, name, "x")
    }
    await putCard(root, "bin/x", "x")
    const { projects, unread, strayIn } = await known(file)
    expect([projects, unread, strayIn]).toEqual([[], [], []])
  })

  test.each(["notes.txt", "Acme.JSON", "Acme .json", "Acme.json.bak"])("is not %s, which is a stray", async (name) => {
    const { root, file } = await cardDesk([{ name: "Projects" }], ["Projects"])
    await putCard(root, `Projects/${name}`)
    const found = await known(file)
    expect([found.projects, found.strayIn]).toEqual([[], [`${CARDS}/Projects`]])
  })

  test("names the folder of the records for what lies at its top, and no entry", async () => {
    for (const name of ["Merger.json", "Old/Merger.json"]) {
      const { root, file } = await twoAreas()
      await putCard(root, name)
      expect((await known(file)).strayIn).toEqual([CARDS])
    }
  })

  test("takes the folder of an area in another spelling", async () => {
    const { file } = await cardDesk([{ name: "Projects" }], ["Projects/Acme"], { "projects/Acme": {} })
    const [only] = (await known(file)).projects
    expect([only!.path, only!.record?.file]).toEqual(["Projects/Acme", `${CARDS}/projects/Acme.json`])
  })

  test("names the folder of an area only where the caller sees the area as a whole", async () => {
    const { root, file } = await twoAreas()
    await putCard(root, "Projects/notes.txt")
    await putCard(root, "Vault/notes.txt")
    expect((await known(file)).strayIn).toEqual([`${CARDS}/Projects`])
    expect((await known(file, { open_places: ["Vault"] })).strayIn).toEqual([`${CARDS}/Projects`, `${CARDS}/Vault`])
  })
})

describe("folders of records that cannot be read", () => {
  test.each([
    ["a link", (at: string) => symlink("nowhere", at)],
    ["a file", (at: string) => writeFile(at, "")],
  ])("is that of an area which is %s", async (_, make) => {
    const { root, file } = await twoAreas()
    for (const area of ["Projects", "Vault"]) {
      await rm(join(root, CARDS, area), { recursive: true })
      await make(join(root, CARDS, area))
    }
    const found = await known(file)
    expect([found.projects, found.unread, leftOutOf(found)]).toEqual([[], [`${CARDS}/Projects`], ["Vault"]])
  })

  test.each([
    ["a link", async (at: string) => symlink(".", at)],
    ["a file", (at: string) => writeFile(at, "")],
  ])("is that of the records which is %s", async (_, make) => {
    const { root, file } = await twoAreas(["Projects/Ledger"])
    await rm(join(root, CARDS), { recursive: true })
    await make(join(root, CARDS))
    const found = await known(file)
    expect([pathsOf(found), found.unread]).toEqual([["Projects/Ledger"], [CARDS]])
  })

  test.skipIf(ROOT)("are those without permission", async () => {
    const { root, file } = await twoAreas()
    await withMode(join(root, CARDS, "Projects"), 0o000, async () => {
      expect((await known(file)).unread).toEqual([`${CARDS}/Projects`])
    })
    await withMode(join(root, CARDS), 0o000, async () => {
      expect((await known(file)).unread).toEqual([CARDS])
    })
  })

  test("are none where the folder of the records is not there", async () => {
    const { file } = await cardDesk([{ name: "Projects" }], ["Projects/Acme"])
    const { projects, unread } = await known(file)
    expect([projects.map(({ path, record }) => [path, record]), unread]).toEqual([[["Projects/Acme", undefined]], []])
  })
})

test.skipIf(ROOT)("no record is read of an area that cannot be listed", async () => {
  const areas = [{ name: "Projects" }, { name: "Vault", audience: "restricted", projects: OPENED }]
  const records = { "Projects/Acme": {}, "Projects/Old Shop": {}, "Vault/Gone": {} }
  const { root, file } = await cardDesk(areas, ["Projects/Acme", "Vault/Key"], records)
  for (const area of ["Projects", "Vault"]) await chmod(join(root, area), 0o100)
  try {
    const found = await known(file, { clearance: "private" })
    expect([found.projects, found.areas.map(({ unlisted }) => unlisted)]).toEqual([[], [true, true]])
  } finally {
    for (const area of ["Projects", "Vault"]) await chmod(join(root, area), 0o700)
  }
})

test("lists by area in the layout's order, then by name", async () => {
  const areas = [{ name: "Work" }, { name: "Home" }]
  const records = { "Home/beta": {}, "Work/Zulu": {}, "Work/alpha": {} }
  const { file } = await cardDesk(areas, ["Work/Mike", "Home/Alpha"], records)
  expect(pathsOf(await known(file))).toEqual(["Work/alpha", "Work/Mike", "Work/Zulu", "Home/Alpha", "Home/beta"])
})

test("fails for a cancellation", async () => {
  const { file } = await twoAreas()
  const reading = knownProjects(await openAs(file), AbortSignal.abort("stop"))
  await expect(reading).rejects.toMatchObject({ name: "AbortError" })
})
