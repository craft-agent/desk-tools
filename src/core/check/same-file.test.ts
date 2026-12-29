import { afterEach, describe, expect, test } from "bun:test"
import { symlink } from "node:fs/promises"
import { join } from "node:path"
import { deskOf, removeTemporaryFolders, temporaryFolder } from "../layout/load.testing"
import { check, placeOf, writeFiles } from "./check.testing"

const TEXT = "Run the whole test suite twice before you hand anything to review. Read `./gone.md`.\n"

afterEach(removeTemporaryFolders)

/** The paths of the places with something to put right, and each guide with the one it is the same file as. */
function told(result: any) {
  return {
    places: result.places.map((place: { path: string }) => place.path),
    guides: result.guides.map(({ path, same_as }: { path: string; same_as?: string }) => [path, same_as]),
  }
}

async function desk() {
  return deskOf([{ name: "Projects" }], ["Projects/Acme", "Projects/Birch", "Projects/Cedar"])
}

describe("one file as two guides", () => {
  test("tells its findings where the file lies, also where a guide above links to it", async () => {
    const { root, file } = await desk()
    await writeFiles(root, { "Projects/Birch/AGENTS.md": TEXT })
    for (const link of ["AGENTS.md", "Projects/Acme/AGENTS.md", "Projects/Cedar/AGENTS.md"]) {
      await symlink(join(root, "Projects", "Birch", "AGENTS.md"), join(root, link))
    }
    const result = await check(file)
    const home = "Projects/Birch/AGENTS.md"
    expect(told(result)).toEqual({
      places: ["Projects/Birch"],
      guides: [
        ["AGENTS.md", home],
        ["Projects/Acme/AGENTS.md", home],
        [home, undefined],
        ["Projects/Cedar/AGENTS.md", home],
      ],
    })
    expect(placeOf(result, "Projects/Birch").guide_findings.map(({ kind }: { kind: string }) => kind)).toEqual([
      "missing_path",
    ])
    expect(result).toMatchObject({ projects_total: 3, projects_in_order: 2 })
  })

  test("is compared with itself nowhere, also where a project links to the area's", async () => {
    const { root, file } = await desk()
    await writeFiles(root, { "Projects/AGENTS.md": TEXT })
    for (const name of ["Acme", "Birch"]) {
      await symlink(join(root, "Projects", "AGENTS.md"), join(root, "Projects", name, "AGENTS.md"))
    }
    const whole = await check(file)
    expect(told(whole).places).toEqual(["Projects"])
    expect(placeOf(whole, "Projects").guide_findings_total).toBe(1)
  })

  test("tells with project what is in a file of a guide above, which nothing else would report", async () => {
    const { root, file } = await desk()
    await writeFiles(root, { "AGENTS.md": "Do the work.\n", "Projects/AGENTS.md": TEXT })
    await symlink(join(root, "Projects", "AGENTS.md"), join(root, "Projects", "Acme", "AGENTS.md"))
    const result = await check(file, { project: "Acme" })
    expect(told(result)).toEqual({
      places: ["Projects/Acme"],
      guides: [["Projects/Acme/AGENTS.md", "Projects/AGENTS.md"]],
    })
    expect(placeOf(result, "Projects/Acme").guide_findings).toEqual([
      { kind: "missing_path", line: 1, text: "./gone.md" },
    ])
    expect(result.projects_in_order).toBe(0)
  })

  test.each([{}, { project: "Acme" }])("reads its paths from where the file lies, asked with %o", async (args) => {
    const form = { kept: ["docs"] }
    const folders = ["Projects/Acme", "Projects/Birch/docs"]
    const { root, file } = await deskOf([{ name: "Projects" }], folders, { form })
    await writeFiles(root, {
      "Projects/Birch/docs/pricing.md": "",
      "Projects/Birch/AGENTS.md": "Read `docs/pricing.md` first.\n",
    })
    await symlink(join(root, "Projects", "Birch", "AGENTS.md"), join(root, "Projects", "Acme", "AGENTS.md"))
    expect((await check(file, args)).places).toEqual([])
  })

  test.each([
    [{ project: "Ledger" }, "Projects/Ledger"],
    [{}, "Projects/Acme"],
  ])("names no restricted project to those who get it elsewhere, asked with %o", async (args, teller) => {
    const projects = ["Ledger", "Vault"].map((name) => ({ name, audience: "restricted" }))
    const folders = ["Projects/Acme", "Projects/Ledger", "Projects/Vault"]
    const { root, file } = await deskOf([{ name: "Projects", projects }], folders)
    await writeFiles(root, { "Projects/Acme/AGENTS.md": "Ask about Vault.\n" })
    await symlink(join(root, "Projects", "Acme", "AGENTS.md"), join(root, "Projects", "Ledger", "AGENTS.md"))
    const result = await check(file, args, { clearance: "restricted" })
    expect(told(result).places).toEqual([teller])
    expect(placeOf(result, teller).guide_findings).toEqual([
      { kind: "restricted_name", line: 1, text: "Projects/Vault" },
    ])
  })

  test("is compared once in each area that has it, also where another area's place tells of it", async () => {
    const folders = ["Home/Garden", "Projects/Acme", "Projects/Birch", "Projects/Cedar"]
    const { root, file } = await deskOf([{ name: "Home" }, { name: "Projects" }], folders)
    const passage = "Run the whole test suite twice before you hand anything to review"
    await writeFiles(root, { "Home/Garden/AGENTS.md": `${passage}.\n`, "Projects/Birch/AGENTS.md": `${passage}.\n` })
    for (const name of ["Acme", "Cedar"]) {
      await symlink(join(root, "Home", "Garden", "AGENTS.md"), join(root, "Projects", name, "AGENTS.md"))
    }
    const holding = ["Projects/Acme/AGENTS.md", "Projects/Birch/AGENTS.md"]
    expect((await check(file)).places).toStrictEqual([
      {
        path: "Projects",
        guide_findings: [{ kind: "said_in_several", text: passage, with: holding, with_total: 2 }],
        guide_findings_total: 1,
      },
    ])
  })

  test("tells them at the first place where the file lies off the desk", async () => {
    const { root, file } = await desk()
    const outside = await temporaryFolder()
    await writeFiles(outside, { "AGENTS.md": TEXT })
    for (const name of ["Acme", "Birch"]) {
      await symlink(join(outside, "AGENTS.md"), join(root, "Projects", name, "AGENTS.md"))
    }
    expect(told(await check(file))).toEqual({
      places: ["Projects/Acme"],
      guides: [
        ["Projects/Acme/AGENTS.md", undefined],
        ["Projects/Birch/AGENTS.md", "Projects/Acme/AGENTS.md"],
      ],
    })
    expect(told(await check(file, { project: "Birch" })).places).toEqual(["Projects/Birch"])
  })
})
