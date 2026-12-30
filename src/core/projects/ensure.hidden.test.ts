import { afterEach, describe, expect, test } from "bun:test"
import { symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders } from "../layout/load.testing"
import { ensure, refused } from "./ensure.testing"
import { cardDesk } from "./known.testing"
import { snapshot } from "./tree.testing"

afterEach(removeTemporaryFolders)

const PROJECTS = [
  { name: "Vault", audience: "restricted" },
  { name: "Merger", audience: "restricted", folder: "none" },
]

async function hiddenDesk() {
  const areas = [{ name: "Projects", form: { kept: ["docs"], required: ["docs"] }, projects: PROJECTS }]
  const records = {
    "Projects/Vault": { names: ["Strongroom"] },
    "Projects/Orphan": {},
    "Projects/Acme": {},
  }
  const folders = ["Projects/Acme", "Projects/Vault", "elsewhere"]
  const desk = await cardDesk(areas, folders, records)
  await writeFile(join(desk.root, "Projects/Ledger"), "a file")
  await symlink("../elsewhere", join(desk.root, "Projects/Portal"))
  return desk
}

/** Each way in which a name is not free, with the arguments that name it. */
const TAKEN: [string, Record<string, unknown>][] = [
  ["a hidden folder", { name: "Vault" }],
  ["a hidden folder in another case", { name: "VAULT" }],
  ["an entry without a folder", { name: "Merger" }],
  ["a record that is left out", { name: "Orphan" }],
  ["a file", { name: "Ledger" }],
  ["a link", { name: "Portal" }],
]

const WAYS: [string, Record<string, unknown>][] = [
  ["with a folder", {}],
  ["with a record", { summary: "S." }],
  ["without a folder", { no_folder: true }],
  ["with a shared name allowed", { names: ["Strongroom"], shared_name: true }],
]

describe("a name that is not free", () => {
  test.each(TAKEN.flatMap(([what, args]) => WAYS.map(([way, more]) => [what, way, { ...args, ...more }] as const)))(
    "because of %s is refused %s in the same words, and nothing changes",
    async (_, __, args) => {
      const { root, file } = await hiddenDesk()
      const before = await snapshot(root)
      expect(await refused(file, { area: "Projects", ...args })).toEqual({
        code: "invalid_argument",
        message: `"Projects/${(args as { name: string }).name}" cannot be made: the name is not free. Choose another, or ask the person.`,
        details: { reason: "not_free" },
      })
      expect(await snapshot(root)).toEqual(before)
    },
  )

  test("is one too where a fault of the fields follows", async () => {
    const { file } = await hiddenDesk()
    const told = await refused(file, { area: "Projects", name: "Vault", summary: "" })
    expect(told.details).toEqual({ reason: "not_free" })
  })

  test("is one for an orphan only while something in the area is closed to the caller", async () => {
    const { file } = await hiddenDesk()
    const result = await ensure(file, { area: "Projects", name: "Orphan" }, { clearance: "restricted" })
    expect(result).toMatchObject({ created: true, project: { record_file: "cards/Projects/Orphan.json" } })
  })
})

describe("beside what is hidden", () => {
  test("a new project is made", async () => {
    const { file } = await hiddenDesk()
    const result = await ensure(file, { area: "Projects", name: "Beta", names: ["BT"] })
    expect(result).toMatchObject({ created: true, recorded: true })
  })

  test.each([{ name: "Beta", names: ["Strongroom"] }, { name: "Strongroom" }])(
    "a name that only a hidden project has is given, and nothing says so: %j",
    async (args) => {
      const { file } = await hiddenDesk()
      expect(await ensure(file, { area: "Projects", ...args })).toMatchObject({ created: true })
    },
  )
})
