import { afterEach, describe, expect, test } from "bun:test"
import { chmod, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { readItemPath } from "../items/places"
import { openAs, refusal } from "../layout/desk.testing"
import { removeTemporaryFolders } from "../layout/load.testing"
import { findProject } from "./find"
import { cardDesk, CARDS, known, leftOutOf, pathsOf } from "./known.testing"

afterEach(removeTemporaryFolders)

const CARD = `${CARDS}/Projects/Merger.json`

/** Every way a caller can ask for the hidden project. */
const NAMES = [
  "Merger",
  "MERGER",
  "Projects/Merger",
  "Big Deal",
  "big  deal",
  "Projects/Big Deal",
  "BD",
  "Projects/BD",
  "Merger.json",
  CARD,
]

const merger = (changes: Record<string, unknown> = {}) => ({ name: "Merger", audience: "restricted", ...changes })

type Hidden = { kind: string; audience: string; entries: unknown[]; folders: string[] }

const HIDDEN: Hidden[] = [
  { kind: "a folder marked as closed", audience: "private", entries: [merger()], folders: ["Projects/Merger"] },
  {
    kind: "a marked project without a folder",
    audience: "private",
    entries: [merger({ folder: "none" })],
    folders: [],
  },
  { kind: "a project without a folder in a closed area", audience: "restricted", entries: [], folders: [] },
  { kind: "a folder in a closed area", audience: "restricted", entries: [], folders: ["Projects/Merger"] },
]

async function desk({ audience, entries, folders }: Hidden, there: boolean) {
  const areas = [{ name: "Projects", audience, projects: there ? entries : [] }, { name: "Work" }]
  const made = ["Projects", "Work/Acme", ...(there ? folders : [])]
  const records: Record<string, object> = there ? { "Projects/Merger": { names: ["Big Deal", "BD"] } } : {}
  return cardDesk(areas, made, records)
}

/** All that a caller is told of one name, as a name and as a way into the desk. */
async function answers(file: string, name: string) {
  const opened = await openAs(file)
  const told = [await refusal(findProject(opened, name)), await refusal(findProject(await openAs(file), name))]
  if (name.startsWith("Projects/")) told.push(await refusal(readItemPath(await openAs(file), `${name}/drafts/job`)))
  const found = await known(file)
  return JSON.stringify({ told, projects: pathsOf(found), unread: found.unread, strayIn: found.strayIn })
}

describe.each(HIDDEN)("$kind", (hidden) => {
  test("is answered for, by every name, as what nobody has, but for leftOut", async () => {
    const with_ = await desk(hidden, true)
    const without = await desk(hidden, false)
    for (const name of NAMES) expect(await answers(with_.file, name)).toBe(await answers(without.file, name))
    expect((await refusal(findProject(await openAs(with_.file), "BD"))).details).toEqual({
      reason: "unknown_project",
      projects: ["Work/Acme"],
      projects_total: 1,
    })
    expect(leftOutOf(await known(with_.file))).toEqual(["Projects"])
  })
})

describe("the file of a hidden record", () => {
  const [marked, unmarked] = [HIDDEN[0]!, HIDDEN[1]!]

  test.skipIf(process.getuid?.() === 0).each([marked, unmarked])(
    "is never opened, which $kind without permission to read would tell",
    async (hidden) => {
      const { root, file } = await desk(hidden, true)
      const without = await desk(hidden, false)
      await chmod(join(root, CARD), 0o000)
      for (const name of NAMES) expect(await answers(file, name)).toBe(await answers(without.file, name))
    },
  )

  test.each([marked, unmarked])("tells nothing as a broken one or as a link, for $kind", async (hidden) => {
    const broken = await desk(hidden, true)
    await writeFile(join(broken.root, CARD), "{")
    const linked = await desk(hidden, true)
    await symlink("nowhere", join(linked.root, CARDS, "Projects", "MERGER 2.json"))
    const without = await desk(hidden, false)
    for (const name of NAMES) expect(await answers(broken.file, name)).toBe(await answers(without.file, name))
  })

  test("tells nothing after the folder and its entry have got another name", async () => {
    const renamed = [{ name: "Projects", projects: [merger({ name: "Orchard" })] }, { name: "Work" }]
    const records = { "Projects/Merger": { names: ["Big Deal", "BD"] } }
    const { file } = await cardDesk(renamed, ["Projects/Orchard", "Work/Acme"], records)
    const without = await cardDesk([{ name: "Projects" }, { name: "Work" }], ["Projects", "Work/Acme"])
    for (const name of [...NAMES, "Orchard"]) {
      expect(await answers(file, name)).toBe(await answers(without.file, name))
    }
  })

  test("of a folder that another spelling of the name means is left out", async () => {
    const areas = [{ name: "Projects", projects: [merger()] }]
    const { file } = await cardDesk(areas, ["Projects/Merger"], { "Projects/mERGER": { names: ["BD"] } })
    const found = await known(file)
    expect([pathsOf(found), leftOutOf(found)]).toEqual([[], ["Projects"]])
  })
})
