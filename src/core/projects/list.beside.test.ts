import { afterEach, describe, expect, test } from "bun:test"
import { join } from "node:path"
import { removeTemporaryFolders, withMode } from "../layout/load.testing"
import { cardDesk, CARDS, putCard } from "./known.testing"
import { list, listedPaths } from "./read.testing"

afterEach(removeTemporaryFolders)

const unlessRoot = test.skipIf(process.getuid?.() === 0)

const AREAS = [{ name: "Projects" }, { name: "Work" }]

/** Names that several projects have: of two going on, of one going on and one ended, and of two ended. */
const sharedDesk = () =>
  cardDesk(AREAS, ["Projects/Acme", "Projects/Shop", "Work/Acme", "Work/Garden"], {
    "Projects/Shop": { names: ["Big  Deal", "shop", "SHOP", "Old"], status: "ended" },
    "Work/Garden": { names: ["big deal", "Ｓhed"], organization: "Beta" },
    "Work/Shed": { names: ["old"], status: "ended" },
  })

const SHARED = {
  acme: { name: "Acme", projects: ["Projects/Acme", "Work/Acme"] },
  deal: { name: "Big  Deal", projects: ["Projects/Shop", "Work/Garden"] },
  old: { name: "Old", projects: ["Projects/Shop", "Work/Shed"] },
  shed: { name: "Shed", projects: ["Work/Garden", "Work/Shed"] },
}

const sharedIn = async (file: string, args: Record<string, unknown>) => {
  const result = await list(file, args)
  return [result.shared_names, result.shared_names_total]
}

describe("desk_project_read list and shared names", () => {
  test("names those of folders and records, by their first spelling, with all that have them", async () => {
    const { file } = await sharedDesk()
    expect(await sharedIn(file, { status: "all" })).toEqual([Object.values(SHARED), 4])
  })

  test.each([
    [{}, [SHARED.acme, SHARED.deal, SHARED.shed]],
    [{ status: "ended" }, [SHARED.deal, SHARED.old, SHARED.shed]],
    [{ organization: "Beta" }, [SHARED.deal, SHARED.shed]],
  ])("gives those of which one of the projects that matched has them: %j", async (args, shared) => {
    const { file } = await sharedDesk()
    expect(await sharedIn(file, args)).toEqual([shared, shared.length])
  })

  test("gives on every page those of all the projects that matched", async () => {
    const { file } = await sharedDesk()
    const shared = [[SHARED.deal, SHARED.old, SHARED.shed], 3]
    const first = await list(file, { status: "ended", limit: 1 })
    expect([first.shared_names, first.shared_names_total]).toEqual(shared)
    expect(await sharedIn(file, { status: "ended", limit: 1, cursor: first.cursor })).toEqual(shared)
  })

  test("takes a name with the area in front for what it means", async () => {
    const { file } = await cardDesk(AREAS, ["Projects/Acme", "Work/Garden"], {
      "Projects/Acme": { names: ["AC"] },
      "Work/Garden": { names: ["Projects/AC"] },
    })
    expect((await list(file)).shared_names).toEqual([
      { name: "Projects/AC", projects: ["Projects/Acme", "Work/Garden"] },
    ])
  })

  test("says nothing of folders that each name leads to alone", async () => {
    const { file } = await cardDesk(AREAS, ["Projects/Big Deal", "Projects/Big  Deal"])
    const result = await list(file)
    expect([result.projects_total, result.shared_names, result.shared_names_total]).toEqual([2, undefined, undefined])
  })

  test("gives the first 50 by name, with the number of all", async () => {
    const names = Array.from({ length: 51 }, (_, at) => `Name ${String(at).padStart(2, "0")}`)
    const records: Record<string, object> = {}
    for (const [at, from] of [0, 20, 40].entries()) {
      records[`Projects/A${at}`] = records[`Projects/B${at}`] = { names: names.slice(from, from + 20) }
    }
    const folders = Object.keys(records)
    const { file } = await cardDesk(AREAS, [...folders, "Work"], records)
    const result = await list(file)
    expect(result.shared_names.map(({ name }: any) => name)).toEqual(names.slice(0, 50))
    expect(result.shared_names_total).toBe(51)
  })
})

describe("desk_project_read list and what it could not take", () => {
  test("names the folders of records that hold what is no record", async () => {
    const { root, file } = await cardDesk(AREAS, ["Projects/Acme", "Work"])
    await putCard(root, "stray.txt", "x")
    await putCard(root, "Projects/notes.txt", "x")
    expect((await list(file)).not_records).toEqual([CARDS, `${CARDS}/Projects`])
  })

  unlessRoot("names an area that cannot be listed and a folder of records that cannot be read", async () => {
    const { root, file } = await cardDesk(AREAS, ["Projects/Acme", "Work/Garden"], { "Projects/Acme": {} })
    await withMode(join(root, CARDS, "Projects"), 0o000, () =>
      withMode(join(root, "Work"), 0o000, async () => {
        const result = await list(file)
        expect([listedPaths(result), result.unread]).toEqual([["Projects/Acme"], ["Work", `${CARDS}/Projects`]])
      }),
    )
  })
})
