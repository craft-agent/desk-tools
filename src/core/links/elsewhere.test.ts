import { afterEach, describe, expect, spyOn, test } from "bun:test"
import { mkdir, rm, symlink } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders, temporaryFolder } from "../layout/load.testing"
import { realDisk, type Disk } from "../moves/disk"
import { systemError } from "../moves/moves.testing"
import * as search from "../repositories/clones"
import { cloneOf, linksDesk, order } from "./links.testing"
import { before } from "./meddled.testing"

afterEach(removeTemporaryFolders)

const REPOSITORY = "github.com/acme/theme"

/** A `shared` project `Acme` that names an owner, and narrower ones that name one of its repositories. */
async function desk(narrower = ["Lamp"], changes: Record<string, unknown> = {}) {
  const records = {
    "Projects/Acme": ["github.com/acme"],
    ...Object.fromEntries(narrower.map((name) => [`Projects/${name}`, [REPOSITORY]])),
  }
  const areas = [{ name: "Projects", projects: [{ name: "Acme", audience: "shared" }] }]
  const made = await linksDesk(records, { areas, changes })
  const theme = await cloneOf(made.code, "theme", "acme/theme")
  return { ...made, theme, folder: made.folderOf() }
}

const told = (projects = ["Projects/Lamp"], name = "theme") => [{ name, repository: REPOSITORY, projects }]

const ofAcme = async (run: ReturnType<typeof order>) =>
  (await run).projects.find(({ project }) => project === "Projects/Acme")

describe("a link whose repository a project that fewer may see has", () => {
  test("is named when it would be made, when it is made and when it was there", async () => {
    const { file } = await desk()
    for (const args of [{ check: true }, {}, {}]) {
      expect((await ofAcme(order(file, args)))!.elsewhere).toEqual(told())
    }
  })

  test("is named with each project that has the repository", async () => {
    const { file } = await desk(["Lamp", "Oak"])
    expect((await ofAcme(order(file)))!.elsewhere).toEqual(told(["Projects/Lamp", "Projects/Oak"]))
  })

  test("is named when it replaces another, or would", async () => {
    const { file, folder, code } = await desk()
    await mkdir(folder)
    await symlink(join(code, "gone"), join(folder, "theme"))
    expect((await ofAcme(order(file, { check: true })))!.elsewhere).toEqual(told())
    expect((await ofAcme(order(file)))!.elsewhere).toEqual(told())
  })

  test.each([
    ["made", "symlink", false],
    ["replaced", "rename", true],
  ])("is named where another run has %s it meanwhile", async (_, op, stale) => {
    const { file, folder, code, theme } = await desk()
    const at = join(folder, "theme")
    await mkdir(folder)
    if (stale) await symlink(join(code, "gone"), at)
    const disk = before(
      (coming) => coming.op === op && coming.path === at,
      async () => {
        await rm(at, { force: true })
        await symlink(theme, at)
      },
    )
    expect((await ofAcme(order(file, {}, { disk })))!.elsewhere).toEqual(told())
  })

  test("is not named where the name is taken", async () => {
    const { file, folder } = await desk()
    await mkdir(join(folder, "theme"), { recursive: true })
    expect((await ofAcme(order(file)))!.elsewhere).toEqual([])
  })

  test("is not named where it could not be made", async () => {
    const { file, folder } = await desk()
    const disk: Disk = {
      ...realDisk,
      symlink: async (target, path) => {
        if (path === join(folder, "theme")) throw systemError("EACCES", path)
        await realDisk.symlink(target, path)
      },
    }
    expect((await ofAcme(order(file, {}, { disk })))!.elsewhere).toEqual([])
  })

  test("is named by the name that it has while not everything is seen", async () => {
    const { file, folder, code, theme } = await desk()
    await mkdir(folder)
    await symlink(theme, join(folder, "acme--theme"))
    const { clones } = await search.findClones([{ given: code, at: code }], await temporaryFolder())
    const spy = spyOn(search, "findClones").mockResolvedValue({ clones, unread: [], incomplete: true })
    try {
      expect((await ofAcme(order(file)))!.elsewhere).toEqual(told(undefined, "acme--theme"))
    } finally {
      spy.mockRestore()
    }
  })

  test("is not named where the link there leads into a folder that is away", async () => {
    const [here, drive] = [await temporaryFolder(), join(await temporaryFolder(), "away")]
    await cloneOf(here, "theme", "acme/theme")
    const { file, folder } = await desk(["Lamp"], { clones: [here, drive] })
    await mkdir(folder)
    await symlink(join(drive, "theme"), join(folder, "theme"))
    expect(await ofAcme(order(file))).toBeUndefined()
  })
})
