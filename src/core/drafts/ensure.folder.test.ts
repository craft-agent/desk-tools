import { afterEach, describe, expect, setSystemTime, test } from "bun:test"
import { symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { refusal } from "../layout/desk.testing"
import { foldsCase, makeFolders, removeTemporaryFolders, temporaryFolder } from "../layout/load.testing"
import { DRAFTS, ensure, namesIn, todays } from "./ensure.testing"
import { readDraftName } from "./name"
import { draftsDesk, view } from "./read.testing"

const ACME = { name: "site-launch", project: "Acme" }

const taken = (folder: string) => ({
  code: "invalid_argument",
  message: `"${DRAFTS}/${folder}" is taken by something that is no draft. Give the job another name.`,
  details: { reason: "taken" },
})

afterEach(async () => {
  setSystemTime()
  await removeTemporaryFolders()
})

describe("desk_draft_ensure and the folder of a job", () => {
  test("makes a folder named for today and the job, and the drafts folder it needs", async () => {
    const { root, file } = await draftsDesk()
    const opened = await ensure(file, ACME)
    expect(opened).toMatchObject({ path: `${DRAFTS}/${todays("site-launch")}`, created: true })
    expect(await namesIn(root, DRAFTS)).toEqual([todays("site-launch")])
  })

  test("gives the same folder to a second call and to one on a later day, and makes nothing", async () => {
    const { root, file } = await draftsDesk()
    setSystemTime(new Date(2026, 4, 10, 23, 59))
    const first = await ensure(file, ACME)
    expect(await ensure(file, ACME)).toMatchObject({ path: first.path, created: false })
    setSystemTime(new Date(2026, 4, 13, 0, 1))
    const later = await ensure(file, ACME)
    expect(first.path).toBe(`${DRAFTS}/20260510-site-launch`)
    expect(later).toMatchObject({ path: first.path, created: false, started: "2026-05-10" })
    expect(await namesIn(root, DRAFTS)).toEqual(["20260510-site-launch"])
  })

  test("gives a job of another name a folder of its own on the same day", async () => {
    const { root, file } = await draftsDesk()
    await ensure(file, ACME)
    const other = await ensure(file, { name: "site-launch-2", project: "Acme" })
    expect(other).toMatchObject({ path: `${DRAFTS}/${todays("site-launch-2")}`, created: true })
    expect(await namesIn(root, DRAFTS)).toEqual([todays("site-launch"), todays("site-launch-2")])
  })

  test("takes of several drafts of a job the one that started last, and no other job's", async () => {
    const { root, file } = await draftsDesk()
    const folders = ["20260301-job", "20260402-job", "20260315-job", "20260501-job-2", "20260501-other-job"]
    await makeFolders(join(root, DRAFTS), ...folders)
    const opened = await ensure(file, { name: "job", project: "Acme" })
    expect(opened).toMatchObject({ path: `${DRAFTS}/20260402-job`, created: false })
  })

  test("names beside an empty folder the other drafts of the place that started last, at most ten of all", async () => {
    const { root, file } = await draftsDesk()
    const older = Array.from({ length: 9 }, (_, at) => `2026010${at + 1}-old`)
    const newest = ["20260301-alpha", "20260301-beta"]
    await makeFolders(join(root, DRAFTS), ...older, ...newest, "notes", "20269999-no-day")
    await writeFile(join(root, DRAFTS, "20260401-a-file"), "mine\n")
    const beside = {
      other_drafts: [...newest, ...[...older].reverse().slice(0, 8)],
      other_drafts_total: 11,
    }
    const { path, ...made } = await ensure(file, ACME)
    expect(made).toMatchObject({ created: true, ...beside })
    expect(await ensure(file, ACME)).toMatchObject({ path, created: false, files: 0, ...beside })
    await writeFile(join(root, path, "plan.md"), "mine\n")
    expect(await ensure(file, ACME)).not.toHaveProperty("other_drafts")
  })

  test("ends eight calls at once in one folder", async () => {
    const { root, file } = await draftsDesk()
    const opened = await Promise.all(Array.from({ length: 8 }, () => ensure(file, ACME)))
    expect(new Set(opened.map(({ path }) => path))).toEqual(new Set([`${DRAFTS}/${todays("site-launch")}`]))
    expect(opened.filter(({ created }) => created)).toHaveLength(1)
    expect(await namesIn(root, DRAFTS)).toEqual([todays("site-launch")])
  })

  for (const [what, hold] of [
    ["a file", async (path: string) => writeFile(path, "mine\n")],
    ["a link to a folder", async (path: string) => symlink(await temporaryFolder(), path)],
    ["a link to nothing", (path: string) => symlink(join(path, "gone"), path)],
  ] as const) {
    test(`refuses a name that ${what} holds for today, and makes nothing`, async () => {
      const { root, file } = await draftsDesk()
      await makeFolders(root, DRAFTS)
      await hold(join(root, DRAFTS, todays("site-launch")))
      expect(await refusal(ensure(file, ACME))).toEqual(taken(todays("site-launch")))
      expect(await namesIn(root, DRAFTS)).toEqual([todays("site-launch")])
    })
  }

  test("takes a folder of another spelling for no draft, on a volume that folds case", async () => {
    const { root, file } = await draftsDesk()
    await makeFolders(root, `${DRAFTS}/${todays("site-launch").toUpperCase()}`)
    if (!(await foldsCase(await temporaryFolder()))) return
    expect(await refusal(ensure(file, ACME))).toEqual(taken(todays("site-launch")))
  })

  test("uses a job's draft of an earlier day although a file holds today's name", async () => {
    const { root, file } = await draftsDesk()
    await makeFolders(root, `${DRAFTS}/20260101-site-launch`)
    await writeFile(join(root, DRAFTS, todays("site-launch")), "mine\n")
    expect((await ensure(file, ACME)).path).toBe(`${DRAFTS}/20260101-site-launch`)
  })

  test("makes folders that the read of the drafts takes as well named", async () => {
    const { file } = await draftsDesk()
    const opened = await ensure(file, ACME)
    expect(readDraftName(opened.path.split("/").at(-1)!)).toMatchObject({ job: "site-launch" })
    expect(await view(file, opened.path)).not.toHaveProperty("misnamed")
  })

  test("makes a draft at the desk's root for a job that no project owns", async () => {
    const { root, file } = await draftsDesk()
    const opened = await ensure(file, { name: "errand", no_project: true })
    expect(opened).toMatchObject({ path: `drafts/${todays("errand")}`, project: null, created: true })
    expect(await namesIn(root, "drafts")).toEqual([todays("errand")])
  })
})
