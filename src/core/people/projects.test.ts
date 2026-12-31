import { afterEach, describe, expect, test } from "bun:test"
import { join } from "node:path"
import { refusal } from "../layout/desk.testing"
import { removeTemporaryFolders, withMode } from "../layout/load.testing"
import type { AreaProjects } from "../layout/desk"
import { nameKey } from "../layout/names"
import type { KnownProject } from "../projects/known"
import { putCard } from "../projects/known.testing"
import { personProjects } from "./projects"
import { find, list, namesOf, peopleDesk } from "./read.testing"

afterEach(removeTemporaryFolders)

const RECORDS = { records: { folder: "cards" } }

const AREAS = [
  { name: "Projects" },
  {
    name: "Work",
    projects: [
      { name: "Merger", audience: "restricted" },
      { name: "Buyout", audience: "restricted", folder: "none" },
    ],
  },
  { name: "Vault", audience: "restricted" },
]

const FOLDERS = ["Projects/Acme", "Work/Merger", "Work/Beta", "Vault/Key"]

const jane = (...projects: string[]) => ({
  names: ["Jane"],
  projects: projects.map((project) => ({ project, roles: ["design"], note: `On ${project.split("/")[1]}.` })),
})

const given = (project: string, note: string, extra: Record<string, unknown> = {}) => ({
  project,
  roles: ["design"],
  note: `On ${note}.`,
  ...extra,
})

const acme = (note: string) => given("Projects/Acme", note, { name: "Acme Garden Shop" })

async function desk(people: Record<string, object>, areas: unknown[] = AREAS, folders = FOLDERS) {
  const made = await peopleDesk(people, areas, folders, RECORDS)
  await putCard(made.root, "Projects/Acme.json", { names: ["Acme Garden Shop"] })
  await putCard(made.root, "Projects/OldShop.json", {})
  return made
}

const projectsOf = async (file: string) => (await find(file, "Jane")).people[0].projects

describe("a project of a record", () => {
  test("that the caller sees is given by its real path", async () => {
    const paths = ["projects/ACME", "Projects/Acme Garden Shop", "Projects/oldshop", "work/beta"]
    const { file } = await desk({ jane: jane(...paths) })
    expect(await projectsOf(file)).toEqual([
      acme("ACME"),
      acme("Acme Garden Shop"),
      given("Projects/OldShop", "oldshop"),
      given("Work/Beta", "beta"),
    ])
  })

  test.each<[string, string]>([
    ["a hidden folder", "Work/Merger"],
    ["a hidden project without folder or record", "Work/Buyout"],
    ["in a hidden area", "Vault/Key"],
    ["gone, in an area that is partly closed", "Work/Gone"],
    ["gone, in a hidden area", "Vault/Gone"],
    ["in an area that the layout has not, while one is closed", "Club/Gone"],
  ])("is left out where it is %s", async (_, path) => {
    const { file } = await desk({ jane: jane(path) })
    const result = await find(file, "Jane")
    expect(result.people[0]).toEqual({
      person: "jane",
      matched_by: "name",
      matched: "Jane",
      names: ["Jane"],
    })
    expect(result.left_out).toEqual(["Work", "Vault"])
  })

  test("that is gone from an open area is given as recorded, as gone", async () => {
    const { file } = await desk({ jane: jane("projects/Gone") })
    expect(await projectsOf(file)).toEqual([given("projects/Gone", "Gone", { gone: true })])
  })

  test("that is gone from an area the layout has not is told so where nothing is closed", async () => {
    const { file } = await desk({ jane: jane("Club/Gone") }, [{ name: "Projects" }], ["Projects/Acme"])
    expect(await projectsOf(file)).toEqual([given("Club/Gone", "Gone", { gone: true })])
    expect((await find(file, "Jane")).left_out).toEqual([])
  })

  test("is seen by a caller that the area is open to", async () => {
    const { file } = await desk({ jane: jane("Work/Merger", "Work/Gone") })
    const result = await find(file, "Jane", {}, { open_places: ["Work"] })
    expect(result.people[0].projects).toEqual([
      given("Work/Merger", "Merger"),
      given("Work/Gone", "Gone", { gone: true }),
    ])
    expect(result.left_out).toEqual(["Vault"])
  })

  test("has the same answer whether a hidden one is there or not", async () => {
    const people = { jane: jane("Work/Merger", "Projects/Acme") }
    const answer = async (file: string, root: string) =>
      JSON.stringify(await find(file, "Jane")).replaceAll(root, "<desk>")
    const areas = [{ name: "Projects" }, { name: "Work" }]
    const marked = [{ name: "Projects" }, { name: "Work", projects: [{ name: "Merger", audience: "restricted" }] }]
    const there = await desk(people, marked, ["Projects/Acme", "Work/Merger"])
    const hidden = JSON.parse(await answer(there.file, there.root))
    expect(hidden.people[0].projects).toEqual([acme("Acme")])
    const elsewhere = [{ name: "Projects" }, { name: "Work", projects: [{ name: "Other", audience: "restricted" }] }]
    const gone = await desk(people, elsewhere, ["Projects/Acme", "Work/Other"])
    expect(JSON.parse(await answer(gone.file, gone.root))).toEqual(hidden)

    const unnamed = { jane: jane("Projects/Acme") }
    const closed = await desk(unnamed, marked, ["Projects/Acme", "Work/Merger"])
    const open = await desk(unnamed, areas, ["Projects/Acme"])
    const { left_out: fromClosed, ...restClosed } = JSON.parse(await answer(closed.file, closed.root))
    const { left_out: fromOpen, ...restOpen } = JSON.parse(await answer(open.file, open.root))
    expect(restClosed).toEqual(restOpen)
    expect([fromClosed, fromOpen]).toEqual([["Work"], []])
  })

  test.skipIf(process.getuid?.() === 0)(
    "of an area that cannot be listed is never said to be gone, and is left out where one is closed there",
    async () => {
      const { file, root } = await desk({ jane: jane("Work/Merger", "Projects/Acme") })
      await withMode(join(root, "Work"), 0o300, async () => {
        expect(await projectsOf(file)).toEqual([acme("Acme")])
        expect((await find(file, "Jane")).left_out).toEqual(["Work", "Vault"])
      })
      const open = await desk({ jane: jane("Work/Beta") }, [{ name: "Work" }], ["Work/Beta"])
      await withMode(join(open.root, "Work"), 0o300, async () => {
        expect(await projectsOf(open.file)).toEqual([given("Work/Beta", "Beta")])
      })
    },
  )
})

describe("a record's path that a visible folder matches by another spelling", () => {
  const area = { area: { name: "Projects", marks: new Map(), withoutFolder: new Map() } } as unknown as AreaProjects
  const visible = { name: "acme", area: "Projects", path: "Projects/acme" } as KnownProject
  const known = (hidden: string[]) => {
    const entry = { ...area, projects: [], hidden: new Set(hidden), unlisted: false }
    const isWithheld = (_: unknown, name: string) => hidden.some((other) => nameKey(other) === nameKey(name))
    return { areas: [entry], projects: [visible], isWithheld }
  }
  const recorded = [{ project: "Projects/Acme", roles: [], otherKeys: [] }]

  // Only a volume that keeps the two spellings apart can hold both folders.
  test("is left out where a hidden folder can be meant", () => {
    const projects = known(["Acme"])
    expect(personProjects(projects, new Set(projects.areas), recorded)).toEqual([])
  })

  test("is the visible one where none is hidden", () => {
    const told = personProjects(known(["Other"]), new Set(), recorded)
    expect(told.map(({ shown }) => shown)).toEqual([{ project: "Projects/acme" }])
  })
})

describe("a path that several projects answer to", () => {
  const areas = [{ name: "Projects" }, { name: "Work" }]
  const two = async (listed: unknown[] = areas, folders: string[] = []) => {
    const made = await desk({ jane: jane("Work/Twin") }, listed, ["Projects/Acme", "Work/Shed", ...folders])
    await putCard(made.root, "Projects/Acme.json", { names: ["Work/Twin"] })
    await putCard(made.root, "Work/Shed.json", { names: ["Twin"] })
    return made
  }

  test("is given as recorded", async () => {
    const { file } = await two()
    expect(await projectsOf(file)).toEqual([given("Work/Twin", "Twin")])
  })

  test("is given as recorded in an area that is open, though another is closed", async () => {
    const { file } = await two([...areas, { name: "Vault", audience: "restricted" }], ["Vault/Key"])
    expect(await projectsOf(file)).toEqual([given("Work/Twin", "Twin")])
  })

  test("is left out where something in its area is closed", async () => {
    const marked = [{ name: "Projects" }, { name: "Work", projects: [{ name: "Key", audience: "restricted" }] }]
    const { file } = await two(marked, ["Work/Key"])
    expect((await find(file, "Jane")).people[0]).not.toHaveProperty("projects")
  })
})

describe("an area that the layout alone says is closed", () => {
  const closedOnly = (entry: Record<string, unknown>) => [{ name: "Work", projects: [entry] }]

  test("is one with a hidden project that has no folder and no record", async () => {
    const areas = closedOnly({ name: "Buyout", audience: "restricted", folder: "none" })
    const { file } = await desk({ jane: jane("Work/Buyout") }, areas, ["Work/Beta"])
    const result = await find(file, "Jane")
    expect(result.people[0]).not.toHaveProperty("projects")
    expect(result.left_out).toEqual(["Work"])
  })

  test.skipIf(process.getuid?.() === 0)("is one with a hidden folder where it cannot be listed", async () => {
    const areas = closedOnly({ name: "Merger", audience: "restricted" })
    const { file, root } = await desk({ jane: jane("Work/Merger") }, areas, ["Work/Merger"])
    await withMode(join(root, "Work"), 0o300, async () => {
      const result = await find(file, "Jane")
      expect(result.people[0]).not.toHaveProperty("projects")
      expect(result.left_out).toEqual(["Work"])
    })
  })
})

describe("list with a project", () => {
  const people = {
    jane: jane("Projects/Acme"),
    kim: jane("Work/Beta", "projects/acme"),
    sam: jane("Work/Beta"),
    lee: { names: ["Lee"] },
  }

  test.each(["Acme", "Projects/Acme", "Acme Garden Shop"])("gives who works on %s", async (project) => {
    const { file } = await desk(people)
    const result = await list(file, { project })
    expect(namesOf(result)).toEqual(["jane", "kim"])
    expect(result.people_total).toBe(2)
  })

  test("gives who works on a project that has a record and no folder", async () => {
    const { file } = await desk({ jane: jane("Projects/OldShop"), sam: jane("Projects/Gone") })
    expect(namesOf(await list(file, { project: "OldShop" }))).toEqual(["jane"])
  })

  test("refuses a hidden project as one that nobody has", async () => {
    const { file } = await desk(people)
    const hidden = await refusal(list(file, { project: "Merger" }))
    const unknown = await refusal(list(file, { project: "Nobody" }))
    expect(hidden.code).toBe("not_found")
    expect(JSON.stringify(hidden).replaceAll("Merger", "Nobody")).toBe(JSON.stringify(unknown))
  })
})
