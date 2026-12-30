import { afterEach, describe, expect, test } from "bun:test"
import { removeTemporaryFolders } from "../layout/load.testing"
import { edit, refused } from "./edit.testing"
import { cardDesk } from "./known.testing"
import { snapshot } from "./tree.testing"

afterEach(removeTemporaryFolders)

const PROJECTS = [
  { name: "Vault", audience: "restricted" },
  { name: "Merger", audience: "restricted", folder: "none" },
  { name: "Cellar", audience: "restricted" },
  { name: "Attic", audience: "restricted" },
]

function hiddenDesk() {
  const areas = [{ name: "Projects", projects: PROJECTS }]
  return cardDesk(areas, ["Projects/Acme", "Projects/Vault", "Projects/Cellar", "Projects/Attic"], {
    "Projects/Acme": { summary: "S." },
    "Projects/Vault": { names: ["Strongroom"], organization: "Vault Holdings" },
    "Projects/Merger": { names: ["Beta Deal"] },
    "Projects/Orphan": { names: ["Lost"] },
    "Projects/Cellar": "{",
  })
}

/** Every name by which something hidden could be asked for. */
const HIDDEN = [
  "Vault",
  "VAULT",
  "Strongroom",
  "Projects/Vault",
  "Projects/Strongroom",
  "Vault Holdings",
  "Merger",
  "Beta Deal",
  "Orphan",
  "Lost",
  "Cellar",
  "Projects/Attic",
]

const CALLS: Record<string, unknown>[] = [
  {},
  { summary: "New.", old_summary: "Guess." },
  { summary: "New.", clear: ["summary"] },
  { add_names: ["Yard"] },
]

describe("a project that the caller may not see", () => {
  test.each(HIDDEN)("is answered as a name that nobody has: %s", async (name) => {
    const { root, file } = await hiddenDesk()
    const before = await snapshot(root)
    for (const call of CALLS) {
      const told = await refused(file, { project: name, ...call })
      const nobody = await refused(file, { project: "Nobody", ...call })
      expect(told).toEqual(JSON.parse(JSON.stringify(nobody).replaceAll("Nobody", name)))
    }
    expect(await snapshot(root)).toEqual(before)
  })

  test("is changed by a caller that may see it", async () => {
    const { file } = await hiddenDesk()
    const options = { clearance: "restricted" }
    const result = await edit(file, { project: "Strongroom", add_names: ["Safe"] }, options)
    expect(result.project.path).toBe("Projects/Vault")
  })

  test("has names that are given beside it without a word of it", async () => {
    const { file } = await hiddenDesk()
    const result = await edit(file, { project: "Acme", add_names: ["Strongroom", "Vault", "Beta Deal"] })
    expect(result.project.names).toEqual(["Strongroom", "Vault", "Beta Deal"])
  })
})
