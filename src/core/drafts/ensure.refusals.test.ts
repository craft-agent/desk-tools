import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, rename, stat, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { refusal } from "../layout/desk.testing"
import {
  deskOf,
  INIT_COMMAND,
  makeFolders,
  removeTemporaryFolders,
  temporaryFolder,
  withMode,
} from "../layout/load.testing"
import { context, DRAFTS, ensure, namesIn, ROOT } from "./ensure.testing"
import { jobPlace, openedDraft } from "./job"
import { draftsDesk, HIDDEN } from "./read.testing"

const ACME = { name: "job", project: "Acme" }
const WHOSE = "Say which project owns the job with project, or no_project: true when no single one does."

afterEach(removeTemporaryFolders)

const forbidden = (reason: string, message: string) => ({ code: "forbidden", message, details: { reason } })

describe("desk_draft_ensure and its arguments", () => {
  test("refuses another form of a name, with a proposal where one can be made", async () => {
    const { root, file } = await draftsDesk()
    const rule = "use lowercase letters and digits with single hyphens between them, at most 60 characters"
    const proposals: [string, string][] = [
      ["Site Launch", ', such as "site-launch"'],
      ["  Café -- Ａ1! ", ', such as "cafe-a1"'],
      ["b".repeat(70), `, such as "${"b".repeat(60)}"`],
      ["企画", ""],
      ["", ""],
    ]
    for (const [name, example] of proposals) {
      expect(await refusal(ensure(file, { name, project: "Acme" }))).toEqual({
        code: "invalid_argument",
        message: `"${name}" is no name for a draft: ${rule}${example}.`,
        details: undefined,
      })
    }
    expect(await namesIn(root, "Projects/Acme")).toEqual([])
  })

  test("refuses the name of a draft's folder, which would get a second day in front", async () => {
    const { root, file } = await draftsDesk()
    expect(await refusal(ensure(file, { name: "20260401-site-launch", project: "Acme" }))).toEqual({
      code: "invalid_argument",
      message: '"20260401-site-launch" is the name of a draft\'s folder. Give the job\'s name, "site-launch".',
      details: undefined,
    })
    expect(await namesIn(root, "Projects/Acme")).toEqual([])
    expect((await ensure(file, { name: "20261399-stock", project: "Acme" })).created).toBe(true)
  })

  test("takes no argument for a further folder", async () => {
    const { root, file } = await draftsDesk()
    expect((await refusal(ensure(file, { ...ACME, new: true }))).message).toContain("new: unknown argument")
    expect(await namesIn(root, "Projects/Acme")).toEqual([])
  })

  test("refuses a call that says neither which project nor that none does, or both", async () => {
    const { file } = await draftsDesk()
    for (const args of [{}, { no_project: false }, { project: "Acme", no_project: true }]) {
      expect((await refusal(ensure(file, { name: "job", ...args }))).message).toBe(WHOSE)
    }
  })

  test("refuses the drafts at the root of a caller that may not see them", async () => {
    const { root, file } = await deskOf([], [], { drafts: { folder: "drafts", audience: "restricted" } })
    expect(await refusal(ensure(file, { name: "job", no_project: true }))).toEqual(
      forbidden("out_of_reach", '"drafts" is out of reach. Give the project that owns the job.'),
    )
    expect(await namesIn(root, ".")).toEqual([])
    const opened = await ensure(file, { name: "job", no_project: true }, { clearance: "restricted" })
    expect(opened.created).toBe(true)
  })
})

describe("desk_draft_ensure and the drafts folder", () => {
  test("refuses one that is a link or a file", async () => {
    const { root, file } = await draftsDesk()
    const message = `"${DRAFTS}" is out of reach. A drafts folder is a folder of its own, no link and no file.`
    await symlink(await temporaryFolder(), join(root, DRAFTS))
    expect(await refusal(ensure(file, ACME))).toEqual(forbidden("out_of_reach", message))
    await rename(join(root, DRAFTS), join(await temporaryFolder(), "link"))
    await writeFile(join(root, DRAFTS), "")
    expect(await refusal(ensure(file, ACME))).toEqual(forbidden("out_of_reach", message))
  })

  test.skipIf(ROOT)("refuses one that may not be written, unless the job's draft is there", async () => {
    const { root, file } = await draftsDesk()
    await makeFolders(root, `${DRAFTS}/20260101-old`)
    await withMode(join(root, DRAFTS), 0o500, async () => {
      expect(await refusal(ensure(file, ACME))).toEqual(
        forbidden("not_writable", `There is no permission to make a folder in "${DRAFTS}".`),
      )
      expect((await ensure(file, { name: "old", project: "Acme" })).created).toBe(false)
    })
  })

  test.skipIf(ROOT)("refuses a project where the drafts folder cannot be made", async () => {
    const { root, file } = await draftsDesk()
    await withMode(join(root, "Projects/Acme"), 0o500, async () => {
      expect(await refusal(ensure(file, ACME))).toEqual(
        forbidden("not_writable", 'There is no permission to make a folder in "Projects/Acme".'),
      )
    })
    expect(await namesIn(root, "Projects/Acme")).toEqual([])
  })

  test.skipIf(ROOT)("refuses one that may not be listed", async () => {
    const { root, file } = await draftsDesk()
    await mkdir(join(root, DRAFTS))
    await withMode(join(root, DRAFTS), 0o000, async () => {
      expect(await refusal(ensure(file, ACME))).toEqual(
        forbidden("unreadable", `There is no permission to look at "${DRAFTS}".`),
      )
    })
  })

  test("makes the folders of a restricted place for its owner alone, and no others", async () => {
    const { root, file } = await draftsDesk()
    await mkdir(join(root, "usual"))
    const mode = async (path: string) => (await stat(join(root, path))).mode & 0o777
    const open = await ensure(file, ACME)
    const closed = await ensure(file, { name: "job", project: HIDDEN }, { clearance: "restricted" })
    expect([await mode(DRAFTS), await mode(open.path)]).toEqual([await mode("usual"), await mode("usual")])
    expect([await mode(`Projects/${HIDDEN}/drafts`), await mode(closed.path)]).toEqual([0o700, 0o700])
  })

  test("is stale where the project went after it was found, and makes nothing in its place", async () => {
    const { root, file } = await draftsDesk()
    const args = { name: "job", project: "Acme" }
    const place = await jobPlace(args, context(file), INIT_COMMAND)
    await rename(join(root, "Projects/Acme"), join(await temporaryFolder(), "Acme"))
    const gone = await refusal(openedDraft(place, args.name, new Date()))
    expect(gone).toEqual({
      code: "stale",
      message: "The desk changed while it was read. Call again.",
      details: undefined,
    })
    await mkdir(join(root, "Projects/Acme"))
    expect((await refusal(openedDraft(place, args.name, new Date()))).code).toBe("stale")
    expect(await namesIn(root, "Projects/Acme")).toEqual([])
  })
})
