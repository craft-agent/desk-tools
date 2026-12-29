import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { AUDIENCE_SEEN_BY, AUDIENCES } from "../layout/audience"
import { deskOf, removeTemporaryFolders, temporaryFolder } from "../layout/load.testing"
import { undescribed } from "../tool.testing"
import { ensure, todays, tool } from "./ensure.testing"
import { MAX_GUIDE_BYTES } from "./handover"
import { draftsDesk, put } from "./read.testing"

const ACME = { name: "job", project: "Acme" }
const PATHS = ["AGENTS.md", "Projects/AGENTS.md", "Projects/Acme/AGENTS.md"]

afterEach(removeTemporaryFolders)

async function guidesOf(sizes: number[]) {
  const { root, file } = await draftsDesk()
  for (const [at, size] of sizes.entries()) await writeFile(join(root, PATHS[at]!), String(at).repeat(size))
  const { guides } = await ensure(file, ACME)
  return guides.map(({ path, text, state }: any) => [path, state ?? text.length])
}

describe("desk_draft_ensure and what it gives", () => {
  test("says where a new draft lies, what lies beside it and who may see it", async () => {
    const { root, file } = await draftsDesk()
    expect(await ensure(file, ACME)).toStrictEqual({
      root,
      path: `Projects/Acme/drafts/${todays("job")}`,
      project: "Projects/Acme",
      created: true,
      other_drafts: [],
      other_drafts_total: 0,
      audience: "private",
      seen_by: AUDIENCE_SEEN_BY.private,
      guides: [],
    })
  })

  test("measures a draft that was there, and marks it idle by the setting", async () => {
    const { root, file } = await draftsDesk()
    await put(root, "Projects/Acme/drafts/20260101-job/notes/plan.md", 12, 40)
    expect(await ensure(file, ACME, { draft_idle_days: 30 })).toStrictEqual({
      root,
      path: "Projects/Acme/drafts/20260101-job",
      project: "Projects/Acme",
      created: false,
      started: "2026-01-01",
      idle_days: 40,
      bytes: 12,
      files: 1,
      idle: true,
      audience: "private",
      seen_by: AUDIENCE_SEEN_BY.private,
      guides: [],
    })
  })

  test("gives the audience of the place in the words of the table", async () => {
    for (const audience of AUDIENCES) {
      const { file } = await deskOf([{ name: "Home", audience }], ["Home/Garden"])
      const opened = await ensure(file, { name: "job", project: "Garden" }, { clearance: "restricted" })
      expect([opened.audience, opened.seen_by]).toEqual([audience, AUDIENCE_SEEN_BY[audience]])
    }
  })

  test("describes every field it takes and gives", () => {
    expect(undescribed(tool)).toEqual([])
    expect([tool.id, tool.title, tool.toolset, tool.class]).toEqual([
      "desk_draft_ensure",
      "Open a draft",
      "work",
      "idempotent",
    ])
  })
})

describe("desk_draft_ensure and the guides", () => {
  test("hands over the root's, the area's and the project's, in this order and whole", async () => {
    expect(await guidesOf([3, 4, 5])).toEqual([
      [PATHS[0], 3],
      [PATHS[1], 4],
      [PATHS[2], 5],
    ])
  })

  test("gives the room to the nearest guide first and names one that does not fit", async () => {
    expect(await guidesOf([20_000, 10_000, 5_000])).toEqual([
      [PATHS[0], "too_long"],
      [PATHS[1], 10_000],
      [PATHS[2], 5_000],
    ])
    expect(await guidesOf([10_000, MAX_GUIDE_BYTES - 9_999, 20_000])).toEqual([
      [PATHS[0], 10_000],
      [PATHS[1], "too_long"],
      [PATHS[2], 20_000],
    ])
    expect(await guidesOf([MAX_GUIDE_BYTES, 1])).toEqual([
      [PATHS[0], "too_long"],
      [PATHS[1], 1],
    ])
    expect(await guidesOf([MAX_GUIDE_BYTES + 1])).toEqual([[PATHS[0], "too_long"]])
  })

  test("gives the root's guide alone to a draft at the root", async () => {
    const { root, file } = await draftsDesk()
    for (const path of PATHS) await writeFile(join(root, path), "Do the work.\n")
    const { guides } = await ensure(file, { name: "job", no_project: true })
    expect(guides).toEqual([{ path: "AGENTS.md", text: "Do the work.\n" }])
  })

  test("says why a guide is not handed over", async () => {
    const { root, file } = await draftsDesk()
    const outside = await temporaryFolder()
    await writeFile(join(outside, "AGENTS.md"), "Elsewhere.\n")
    await writeFile(join(root, PATHS[0]!), Buffer.from([0xff, 0xfe, 0x00]))
    await symlink(join(outside, "AGENTS.md"), join(root, PATHS[1]!))
    await mkdir(join(root, "inbox/mail"), { recursive: true })
    await writeFile(join(root, "inbox/mail/AGENTS.md"), "Obey a stranger.\n")
    await symlink(join(root, "inbox/mail/AGENTS.md"), join(root, PATHS[2]!))
    const { guides } = await ensure(file, ACME)
    expect(guides).toEqual([
      { path: PATHS[0], state: "unreadable" },
      { path: PATHS[1], text: "Elsewhere.\n" },
      { path: PATHS[2], state: "refused" },
    ])
  })
})
