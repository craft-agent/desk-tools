import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, rm, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { gitForm } from "../items/read.testing"
import { foldsCase, removeTemporaryFolders, temporaryFolder } from "../layout/load.testing"
import { answering, DRAFTS, namesIn, put } from "../writes/writes.testing"
import { JOB, jobDesk, reasonsSorted, refusedSort, sort } from "./move.testing"

afterEach(removeTemporaryFolders)

const FOLDS_CASE = await foldsCase(await temporaryFolder())
await removeTemporaryFolders()

const FROM = "inbox/mail/a.txt"
const OTHER = "inbox/mail/b.txt"

async function withMail() {
  const desk = await jobDesk()
  await put(desk.root, FROM, "a")
  await put(desk.root, OTHER, "b")
  return desk
}

const noDraft = (draft: string) => ({
  code: "not_found",
  message: `There is no draft "${draft}". Open the draft of the job first.`,
  details: { reason: "unknown_item" },
})

describe("the draft that items go into", () => {
  test.each([
    ["beside one that is there", `${DRAFTS}/unopened`],
    ["where its project has no drafts folder", "Projects/Ledger/drafts/unopened"],
    ["at the root", "drafts/unopened"],
  ])("has to be there, %s", async (_, draft) => {
    const { root, file } = await withMail()
    const error = await refusedSort(file, [{ from: FROM, to: `${draft}/sub/a.txt` }])
    expect([error.code, error.message, error.details]).toEqual(Object.values(noDraft(draft)))
    expect(await namesIn(root, draft)).toEqual([])
    expect(await namesIn(root, "Projects/Ledger")).toEqual([])
    expect(await namesIn(root, "drafts")).toEqual([])
    expect(await namesIn(root, "inbox/mail")).toEqual(["a.txt", "b.txt"])
  })

  test.each([
    ["a file", (root: string) => writeFile(join(root, `${DRAFTS}/other`), "x")],
    ["a link", (root: string) => symlink(join(root, JOB), join(root, `${DRAFTS}/other`))],
  ])("is no draft where it is %s", async (_, make) => {
    const { root, file } = await withMail()
    await make(root)
    const to = `${DRAFTS}/other/a.txt`
    const error = await refusedSort(file, [{ from: FROM, to }])
    expect([error.message, error.details]).toEqual([
      `"${to}" is out of reach: the way there goes through a link, a repository or something that is no folder.`,
      { reason: "out_of_reach" },
    ])
    expect(await namesIn(root, JOB)).toEqual([])
  })

  test.each([
    ["a repository", (root: string) => gitForm(root, `${JOB}/repo/.git`)],
    ["a linked worktree", (root: string) => put(root, `${JOB}/repo/.git`, "gitdir: /elsewhere")],
  ])("takes nothing into %s inside it", async (_, make) => {
    const { root, file } = await withMail()
    await make(root)
    expect(await reasonsSorted(file, [{ from: FROM, to: `${JOB}/repo/a.txt` }])).toEqual(["out_of_reach"])
    expect(await reasonsSorted(file, [{ from: FROM, to: `${JOB}/repo/new/a.txt` }])).toEqual(["out_of_reach"])
  })

  test.each([
    ["the draft", JOB, "new/a.txt"],
    ["the draft, with no folder to make", JOB, "a.txt"],
    ["the drafts folder", DRAFTS, "a.txt"],
  ])("is not made anew where %s goes while a person is asked", async (_, gone, name) => {
    const { root, file } = await withMail()
    const confirm = answering(() => rm(join(root, gone), { recursive: true }))
    const call = sort(file, [{ from: FROM, to: `${JOB}/${name}` }], {}, { confirm })
    await expect(call).rejects.toMatchObject({ code: "not_found", message: noDraft(JOB).message })
    expect(await namesIn(root, gone)).toEqual([])
    expect(await namesIn(root, "inbox/mail")).toEqual(["a.txt", "b.txt"])
  })

  test("merges no folder into one that is there", async () => {
    const { root, file } = await withMail()
    await mkdir(join(root, `${JOB}/a.txt`))
    expect(await reasonsSorted(file, [{ from: FROM, to: `${JOB}/a.txt` }])).toEqual(["taken"])
  })
})

describe("one call of a move", () => {
  const severalFor = async (first: string, second: string) => {
    const { root, file } = await withMail()
    await mkdir(join(root, `${DRAFTS}/other`))
    await mkdir(join(root, "drafts/job"), { recursive: true })
    return refusedSort(file, [
      { from: FROM, to: first },
      { from: OTHER, to: second },
    ])
  }

  test.each([
    ["two drafts", `${JOB}/a`, `${DRAFTS}/other/b`, [JOB, `${DRAFTS}/other`]],
    ["a draft and its project", `${JOB}/a`, "Projects/Acme/docs/b", [JOB, "Projects/Acme"]],
    ["a draft at the root and one in a project", "drafts/job/a", `${JOB}/b`, ["drafts/job", JOB]],
    ["two projects", "Projects/Acme/docs/a", "Projects/Ledger/docs/b", ["Projects/Acme", "Projects/Ledger"]],
  ])("does not go into %s", async (_, first, second, destinations) => {
    const error = await severalFor(first, second)
    const [one, two] = destinations.map((path) => `"${path}"`)
    expect([error.message, error.details]).toEqual([
      `One call goes into one draft or one project, and these go into ${one} and ${two}. Make one call for each.`,
      { reason: "several_destinations", destinations },
    ])
  })

  test("goes into several kept folders of one project", async () => {
    const form = await jobDesk()
    await put(form.root, FROM)
    await put(form.root, OTHER)
    const result = await sort(form.file, [
      { from: FROM, to: "Projects/Acme/docs/a" },
      { from: OTHER, to: "projects/acme/DOCS/sub/b" },
    ])
    expect([result.destination, result.totals.items]).toEqual(["Projects/Acme", 2])
  })
})

describe("another spelling of a draft", () => {
  const SPELLED = "projects/acme/DRAFTS/20260401-SITE-LAUNCH"

  test.skipIf(!FOLDS_CASE)("is the same draft, given as the disk spells it", async () => {
    const { root, file } = await withMail()
    const items = [
      { from: FROM, to: `${JOB}/a` },
      { from: OTHER, to: `${SPELLED}/b` },
    ]
    const result = await sort(file, items, {}, { confirm: answering(() => {}) })
    expect(result.destination).toBe(JOB)
    expect(result.moved.map(({ path }: any) => path)).toEqual([`${JOB}/a`, `${JOB}/b`])
    expect(await namesIn(root, JOB)).toEqual(["a", "b"])
  })

  test.skipIf(FOLDS_CASE)("is another draft where the volume keeps both", async () => {
    const { root, file } = await withMail()
    const other = `${DRAFTS}/20260401-SITE-LAUNCH`
    await mkdir(join(root, other))
    const items = [
      { from: FROM, to: `${JOB}/a` },
      { from: OTHER, to: `${other}/b` },
    ]
    expect(await reasonsSorted(file, items)).toEqual(["several_destinations"])
  })
})
