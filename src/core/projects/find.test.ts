import { afterEach, describe, expect, test } from "bun:test"
import { chmod } from "node:fs/promises"
import { join } from "node:path"
import type { Project } from "../layout/desk"
import { openAs, refusal } from "../layout/desk.testing"
import { deskOf, foldsCase, removeTemporaryFolders } from "../layout/load.testing"
import { findProject, projectsNamed } from "./find"

const HIDDEN = "Secret Prospect"

afterEach(removeTemporaryFolders)

const unknown = (name: string, projects: string[]) => ({
  code: "not_found",
  message: `There is no project "${name}" that this caller may see.`,
  details: { reason: "unknown_project", projects, projects_total: projects.length },
})

function hiddenDesk() {
  const areas = [{ name: "Projects", projects: [{ name: HIDDEN, audience: "restricted" }] }]
  return deskOf(areas, [`Projects/${HIDDEN}`, "Projects/Acme"])
}

describe("findProject", () => {
  test("takes a name with or without its area, in any case", async () => {
    const { file } = await deskOf([{ name: "Projects" }], ["Projects/Acme"])
    const desk = await openAs(file)
    for (const name of ["Acme", "acme", "Projects/Acme", "PROJECTS/ACME"]) {
      expect((await findProject(desk, name)).path).toBe("Projects/Acme")
    }
  })

  test("answers for a hidden project as for one that nobody has", async () => {
    const { root, file } = await hiddenDesk()
    const desk = await openAs(file)
    const names = [HIDDEN, `Projects/${HIDDEN}`, "Nobody Has", "Projects/Nobody Has"]
    if (await foldsCase(root)) names.push("sECRET pROSPECT", "projects/SECRET PROSPECT")
    for (const name of names) {
      const told = await refusal(findProject(desk, name))
      expect(JSON.stringify({ ...told, message: told.message.replace(`"${name}"`, '"<name>"') })).toBe(
        JSON.stringify(unknown("<name>", ["Projects/Acme"])),
      )
    }
  })

  test("finds a restricted project that open_places opens", async () => {
    const { file } = await hiddenDesk()
    const desk = await openAs(file, { open_places: [`Projects/${HIDDEN}`] })
    expect((await findProject(desk, HIDDEN)).audience).toBe("restricted")
  })

  test("is not made ambiguous by a hidden project of the same name", async () => {
    const areas = [{ name: "Projects" }, { name: "Vault", audience: "restricted" }]
    const { file } = await deskOf(areas, ["Projects/Acme", "Vault/Acme"])
    expect((await findProject(await openAs(file), "Acme")).path).toBe("Projects/Acme")
  })

  test("lists the paths of the projects that share a name", async () => {
    const { file } = await deskOf([{ name: "Work" }, { name: "Home" }], ["Work/Acme", "Home/ACME"])
    const desk = await openAs(file)
    expect(await refusal(findProject(desk, "Acme"))).toEqual({
      code: "invalid_argument",
      message: '"Acme" is the name of several projects: Work/Acme, Home/ACME. Give one of these paths.',
      details: { reason: "ambiguous", projects: ["Work/Acme", "Home/ACME"] },
    })
    expect((await findProject(desk, "home/acme")).path).toBe("Home/ACME")
  })

  test("takes a part of a name, too many parts and an empty part for unknown", async () => {
    const { file } = await deskOf([{ name: "Projects" }], ["Projects/Acme"])
    const desk = await openAs(file)
    for (const name of ["Acm", "", "/Acme", "Acme/", "Projects//Acme", "Projects/Acme/docs", "Other/Acme"]) {
      expect(await refusal(findProject(desk, name))).toEqual(unknown(name, ["Projects/Acme"]))
    }
  })

  test("lists at most a hundred projects and counts them all", async () => {
    const folders = Array.from({ length: 105 }, (_, at) => `Projects/p${String(at).padStart(3, "0")}`)
    const { file } = await deskOf([{ name: "Projects" }], folders)
    const { details } = await refusal(findProject(await openAs(file), "none"))
    expect(details).toEqual({ reason: "unknown_project", projects: folders.slice(0, 100), projects_total: 105 })
  })

  test.skipIf(process.getuid?.() === 0)("says where a seen area could not be listed, not a closed one", async () => {
    const areas = [
      { name: "Projects", projects: [{ name: HIDDEN, audience: "restricted" }] },
      { name: "Work" },
      { name: "Vault", audience: "restricted" },
      { name: "Home" },
    ]
    const folders = [`Projects/${HIDDEN}`, "Projects/Acme", "Work/Ledger", "Vault/Key", "Home/Garden"]
    const { root, file } = await deskOf(areas, folders)
    const desk = await openAs(file)
    const closed = ["Work", "Vault", "Home"].map((area) => join(root, area))
    for (const area of closed) await chmod(area, 0o000)
    try {
      const told = (name: string) => ({
        code: "not_found",
        message: `There is no project "${name}" that this caller may see. Nothing is known of the projects in Work, Home, which cannot be listed.`,
        details: {
          reason: "unknown_project",
          projects: ["Projects/Acme"],
          projects_total: 1,
          unreadable: ["Work", "Home"],
        },
      })
      for (const name of [HIDDEN, `Projects/${HIDDEN}`, "Nobody Has", "Work/Ledger", "Vault/Key"]) {
        expect(await refusal(findProject(desk, name))).toEqual(told(name))
      }
      expect((await findProject(desk, "Acme")).path).toBe("Projects/Acme")
    } finally {
      for (const area of closed) await chmod(area, 0o700)
    }
  })

  test("throws an AbortError for a cancelled call", async () => {
    const { file } = await deskOf([{ name: "Projects" }], ["Projects/Acme"])
    const found = findProject(await openAs(file), "Acme", AbortSignal.abort())
    await expect(found).rejects.toMatchObject({ name: "AbortError" })
  })
})

describe("projectsNamed", () => {
  const of = (path: string): Project => {
    const [area = "", name = ""] = path.split("/")
    const form = { kept: [], required: [], other: [], free: false }
    return { name, area, path, dir: `/desk/${path}`, id: path, audience: "private", form }
  }
  const paths = (projects: string[], name: string) => projectsNamed(projects.map(of), name).map(({ path }) => path)

  test("takes the one spelled as given among the folders of one area", () => {
    const twins = ["Projects/ACME", "Projects/Acme"]
    expect(paths(twins, "Acme")).toEqual(["Projects/Acme"])
    expect(paths(twins, "projects/ACME")).toEqual(["Projects/ACME"])
    expect(paths(twins, "acme")).toEqual(twins)
  })

  test("takes folders of several areas for ambiguous however they are spelled", () => {
    const spread = ["Home/acme", "Projects/ACME", "Projects/Acme"]
    expect(paths(spread, "Acme")).toEqual(spread)
    expect(paths(spread, "Home/Acme")).toEqual(["Home/acme"])
  })
})
