import { afterEach, describe, expect, test } from "bun:test"
import { chmod, lstat, lutimes, mkdir, readFile, symlink, utimes } from "node:fs/promises"
import { join } from "node:path"
import { foldsCase, removeTemporaryFolders, temporaryFolder } from "../layout/load.testing"
import { bring, stateOf } from "../trash/restore.testing"
import { DRAFTS, HIDDEN, namesIn, put, recordIn, writesDesk } from "../writes/writes.testing"
import { DOCS, keep, tool } from "./promote.testing"

afterEach(removeTemporaryFolders)

const PAST = 1_600_000_000

const FOLDS_CASE = await foldsCase(await temporaryFolder())
await removeTemporaryFolders()

const textAt = (root: string, path: string) => readFile(join(root, path), "utf8")

describe("a promotion", () => {
  test("moves files, a folder and a link of two drafts into kept folders, as they were", async () => {
    const { root, file } = await writesDesk()
    const site = `${DRAFTS}/site`
    await put(root, "drafts/job/prices.csv", "a,b")
    await put(root, "drafts/job/notes.txt", "stays")
    await put(root, `${site}/shots/a.png`, "png")
    await symlink("../outside", join(root, `${site}/shots/out`))
    await symlink("shots", join(root, `${site}/latest`))
    await chmod(join(root, "drafts/job/prices.csv"), 0o640)
    await chmod(join(root, `${site}/shots`), 0o750)
    for (const path of ["drafts/job/prices.csv", `${site}/shots/a.png`, `${site}/shots`]) {
      await utimes(join(root, path), PAST, PAST)
    }
    await lutimes(join(root, `${site}/latest`), PAST, PAST)
    const from = ["drafts/job/prices.csv", `${site}/shots`, `${site}/latest`]
    const to = [`${DOCS}/data/prices.csv`, `${DOCS}/assets/shots`, `${DOCS}/latest`]
    const before = await Promise.all(from.map((path) => stateOf(root, path)))
    const inside = await stateOf(root, `${site}/shots/a.png`)

    const result = await keep(
      file,
      from.map((path, index) => ({ from: path, to: to[index]! })),
    )
    expect(result).toEqual({
      root,
      project: "Projects/Acme",
      promoted: [
        { from: from[0], path: to[0], kind: "file", bytes: 3, files: 1, made: [DOCS, `${DOCS}/data`] },
        {
          from: from[1],
          path: to[1],
          kind: "folder",
          bytes: 13,
          files: 2,
          made: [`${DOCS}/assets`],
          links_cut: [`${DOCS}/assets/shots/out`],
          links_cut_total: 1,
        },
        {
          from: from[2],
          path: to[2],
          kind: "link",
          bytes: 5,
          files: 1,
          links_cut: [`${DOCS}/latest`],
          links_cut_total: 1,
        },
      ],
      totals: { items: 3, files: 4, bytes: 21 },
      left_in_drafts: [
        { draft: "drafts/job", files: 1, bytes: 5 },
        { draft: site, files: 0, bytes: 0 },
      ],
    })
    expect(tool.output.safeParse(result).success).toBe(true)
    expect(await Promise.all(to.map((path) => stateOf(root, path)))).toEqual(before)
    expect(await stateOf(root, `${DOCS}/assets/shots/a.png`)).toEqual(inside)
    expect(await textAt(root, to[0]!)).toBe("a,b")
    expect(await namesIn(root, site)).toEqual([])
    expect(await namesIn(root, "Projects/Acme/.trash")).toEqual([".gitignore"])
    expect(await namesIn(root, ".trash")).toEqual([".gitignore"])
  })

  test("puts a file in the place of another, which a restore brings back", async () => {
    const { root, file } = await writesDesk()
    await put(root, `${DRAFTS}/job/plan.md`, "new")
    await put(root, `${DOCS}/plan.md`, "older")

    const { promoted } = await keep(file, [{ from: `${DRAFTS}/job/plan.md`, to: `${DOCS}/plan.md`, replace: true }])
    const { replaced } = promoted[0]
    expect(await textAt(root, `${DOCS}/plan.md`)).toBe("new")
    expect(await recordIn(root, replaced)).toMatchObject({
      from: "docs/plan.md",
      kind: "file",
      bytes: 5,
      files: 1,
      reason: "replaced",
    })

    await bring(file, [{ entry: replaced, to: `${DOCS}/plan.md`, replace: true }])
    expect(await textAt(root, `${DOCS}/plan.md`)).toBe("older")
  })

  test("takes the file that gives way into the project's trash, also for a draft at the root", async () => {
    const { root, file } = await writesDesk()
    await put(root, "drafts/job/plan.md", "new")
    await put(root, `${DOCS}/plan.md`, "older")

    const { promoted } = await keep(file, [{ from: "drafts/job/plan.md", to: `${DOCS}/plan.md`, replace: true }])
    const { replaced } = promoted[0]
    expect(replaced).toStartWith("Projects/Acme/.trash/")
    expect(await namesIn(root, ".trash")).toEqual([".gitignore"])

    await bring(file, [{ entry: replaced, to: `${DOCS}/plan.md`, replace: true }])
    expect(await textAt(root, `${DOCS}/plan.md`)).toBe("older")
  })

  test("says replace where nothing is there, and replaces nothing", async () => {
    const { root, file } = await writesDesk()
    await put(root, `${DRAFTS}/job/plan.md`, "new")
    const { promoted } = await keep(file, [{ from: `${DRAFTS}/job/plan.md`, to: `${DOCS}/plan.md`, replace: true }])
    expect(promoted[0].replaced).toBeUndefined()
    expect(await textAt(root, `${DOCS}/plan.md`)).toBe("new")
  })

  test("names a folder that several items need once", async () => {
    const { root, file } = await writesDesk()
    await put(root, `${DRAFTS}/job/a.txt`)
    await put(root, `${DRAFTS}/job/b.txt`)
    const items = ["a.txt", "b.txt"].map((name) => ({ from: `${DRAFTS}/job/${name}`, to: `${DOCS}/sub/${name}` }))
    const { promoted } = await keep(file, items)
    expect(promoted.map(({ made }: any) => made)).toEqual([[DOCS, `${DOCS}/sub`], undefined])
  })

  test("makes the folders for the owner alone in a restricted project", async () => {
    const { root, file } = await writesDesk()
    await put(root, "drafts/job/a.txt")
    const hidden = `Projects/${HIDDEN}`
    await keep(file, [{ from: "drafts/job/a.txt", to: `${hidden}/docs/sub/a.txt` }], { clearance: "restricted" })
    for (const path of ["docs", "docs/sub"]) {
      expect((await lstat(join(root, hidden, path))).mode & 0o777).toBe(0o700)
    }
  })

  test("takes a source under another spelling and gives the desk's own", async () => {
    const { root, file } = await writesDesk()
    await put(root, `${DRAFTS}/job/a.txt`)
    const spelled = FOLDS_CASE ? `projects/acme/DRAFTS/JOB/A.TXT` : `projects/acme/DRAFTS/job/a.txt`
    const result = await keep(file, [{ from: spelled, to: "projects/ACME/DOCS/a.txt" }])
    expect(result.promoted[0]).toMatchObject({ from: `${DRAFTS}/job/a.txt`, path: `${DOCS}/a.txt` })
    expect(result.project).toBe("Projects/Acme")
    expect(result.left_in_drafts.map(({ draft }: any) => draft)).toEqual([`${DRAFTS}/job`])
  })

  test.skipIf(!FOLDS_CASE)("goes by the folders as the disk spells them", async () => {
    const { root, file } = await writesDesk()
    await put(root, `${DRAFTS}/job/a.txt`)
    await mkdir(join(root, "Projects/Acme/Docs/Sub"), { recursive: true })
    const { promoted } = await keep(file, [{ from: `${DRAFTS}/job/a.txt`, to: `${DOCS}/SUB/new/a.txt` }])
    expect(promoted[0]).toMatchObject({ path: `${DOCS}/Sub/new/a.txt`, made: [`${DOCS}/Sub/new`] })
  })

  test.skipIf(!FOLDS_CASE)("records a file that gives way by its own spelling", async () => {
    const { root, file } = await writesDesk()
    await put(root, `${DRAFTS}/job/prices.csv`, "new")
    await put(root, `${DOCS}/Prices.csv`, "old")
    const { promoted } = await keep(file, [
      { from: `${DRAFTS}/job/prices.csv`, to: `${DOCS}/prices.csv`, replace: true },
    ])
    const { replaced } = promoted[0]
    expect(await recordIn(root, replaced)).toMatchObject({ from: "docs/Prices.csv" })
    expect(await namesIn(root, DOCS)).toEqual(["prices.csv"])

    await bring(file, [{ entry: replaced, to: `${DOCS}/Prices.csv`, replace: true }])
    expect(await textAt(root, `${DOCS}/Prices.csv`)).toBe("old")
  })
})
