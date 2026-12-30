import { afterEach, describe, expect, test } from "bun:test"
import { symlink } from "node:fs/promises"
import { join } from "node:path"
import { gitForm } from "../items/read.testing"
import { deskOf, removeTemporaryFolders } from "../layout/load.testing"
import { HIDDEN, namesIn, put } from "../writes/writes.testing"
import { JOB, jobDesk, reasonsSorted, refusedSort, sort } from "./move.testing"

afterEach(removeTemporaryFolders)

const FROM = "inbox/mail/a.txt"
const TO = `${JOB}/a.txt`

const NOT_IN_THE_INBOX = "is out of reach. Give the path of an item of the inbox, or of something that lies in one."
const NOWHERE =
  "is out of reach. Give the path that the item gets, its name included: below a draft, or below one of the kept folders of a project."
const IN_ACME = `${NOWHERE} In "Projects/Acme" files are kept below: docs.`

async function withMail() {
  const desk = await jobDesk()
  await put(desk.root, FROM, "a")
  return desk
}

describe("a from of a move", () => {
  test.each([
    "inbox",
    "inbox/mail",
    "inbox/.trash",
    "inbox/.TRASH/a",
    "inbox/.trash/x/item/a.txt",
    "inbox/.git",
    "drafts/job/a.txt",
    `${JOB}/a.txt`,
    "Projects/Acme/docs/a.txt",
    "Projects/Acme",
    "note.txt",
    "elsewhere/mail/a.txt",
  ])("is out of reach as %s", async (from) => {
    const { file } = await withMail()
    const error = await refusedSort(file, [{ from, to: TO }])
    expect([error.code, error.message, error.details]).toEqual([
      "forbidden",
      `"${from}" ${NOT_IN_THE_INBOX}`,
      { reason: "out_of_reach" },
    ])
  })

  test("is out of reach where the inbox is closed, whatever lies there", async () => {
    const { file } = await withMail()
    for (const from of [FROM, "inbox/mail/nothing", "inbox/mail/a/b/c"]) {
      expect(await reasonsSorted(file, [{ from, to: TO }], { clearance: "public" })).toEqual(["out_of_reach"])
    }
  })

  test("gets the answer for a hidden project that it gets for one nobody has, as to does", async () => {
    const { file } = await withMail()
    const answersFor = async (project: string) => {
      const asked = [
        { from: `Projects/${project}/drafts/job/a.txt`, to: TO },
        { from: FROM, to: `Projects/${project}/docs/a.txt` },
        { from: FROM, to: `Projects/${project}/drafts/job/a.txt` },
      ]
      const refused = await Promise.all(asked.map((one) => refusedSort(file, [one])))
      return JSON.stringify(refused.map(({ code, message, details }) => [code, message, details])).replaceAll(
        project,
        "X",
      )
    }
    expect(await answersFor(HIDDEN)).toBe(await answersFor("Nobody"))
    expect(await answersFor(HIDDEN)).toContain("unknown_project")
  })

  test.each([
    "inbox/mail/missing",
    "inbox/.DS_Store",
    "inbox/mail/unpacked/missing",
    "inbox/mail/unpacked/a.txt/inside",
    "inbox/mail/unpacked/.DS_Store",
    "inbox/mail/a.txt/inside/deeper",
  ])("names no item as %s", async (from) => {
    const { root, file } = await withMail()
    await put(root, "inbox/.DS_Store")
    await put(root, "inbox/mail/unpacked/a.txt")
    await put(root, "inbox/mail/unpacked/.DS_Store")
    const error = await refusedSort(file, [{ from, to: TO }])
    expect([error.code, error.message, error.details]).toEqual([
      "not_found",
      `There is no item "${from}".`,
      { reason: "unknown_item" },
    ])
  })

  test.each([
    "inbox/linked/a.txt",
    "inbox/mail/link/a.txt",
    "inbox/mail/unpacked/link/a.txt",
    "inbox/loose/a.txt",
    "inbox/mail/clone/a.txt",
    "inbox/mail/unpacked/inner/a.txt",
    "inbox/mail/unpacked/bare/a.txt",
    "inbox/mail/unpacked/.git/a.txt",
  ])("goes through no link and into no repository: %s", async (from) => {
    const { root, file } = await withMail()
    await put(root, "shelf/a.txt")
    await put(root, "inbox/mail/unpacked/b.txt")
    for (const link of ["inbox/linked", "inbox/mail/link", "inbox/mail/unpacked/link"]) {
      await symlink(join(root, "shelf"), join(root, link))
    }
    for (const repository of ["inbox/loose", "inbox/mail/clone", "inbox/mail/unpacked/inner"]) {
      await put(root, `${repository}/a.txt`)
      await gitForm(root, `${repository}/.git`)
    }
    await gitForm(root, "inbox/mail/unpacked/bare")
    await put(root, "inbox/mail/unpacked/bare/a.txt")
    await put(root, "inbox/mail/unpacked/.git/a.txt")
    const error = await refusedSort(file, [{ from, to: TO }])
    expect([error.message, error.details]).toEqual([`"${from}" ${NOT_IN_THE_INBOX}`, { reason: "out_of_reach" }])
    expect(await namesIn(root, "shelf")).toEqual(["a.txt"])
  })

  test("takes a file called .git for no repository, and moves one", async () => {
    const { root, file } = await jobDesk()
    await put(root, "inbox/mail/.git", "gitdir: ../elsewhere")
    await put(root, "inbox/mail/unpacked/.git", "gitdir: ../elsewhere")
    await put(root, "inbox/mail/unpacked/sub/.git", "gitdir: ../elsewhere")
    await put(root, "inbox/mail/unpacked/sub/a.txt")
    const result = await sort(file, [
      { from: "inbox/mail/unpacked/sub/a.txt", to: TO },
      { from: "inbox/mail/.git", to: `${JOB}/note` },
    ])
    expect(result.totals.items).toBe(2)
  })

  test("moves a repository whole", async () => {
    const { root, file } = await jobDesk()
    await gitForm(root, "inbox/loose/.git")
    const { moved } = await sort(file, [{ from: "inbox/loose", to: `${JOB}/loose`, instruction_files: true }])
    expect(moved[0]).toMatchObject({ path: `${JOB}/loose`, kind: "folder" })
  })
})

describe("a to of a move", () => {
  test.each([
    ["drafts", NOWHERE],
    ["drafts/job", NOWHERE],
    ["drafts/.git/a.txt", NOWHERE],
    ["inbox/a.txt", NOWHERE],
    ["inbox/mail/b.txt", NOWHERE],
    ["elsewhere/docs/a.txt", NOWHERE],
    ["Projects", NOWHERE],
    ["Projects/Acme", IN_ACME],
    ["Projects/Acme/drafts", IN_ACME],
    [JOB, IN_ACME],
    ["Projects/Acme/docs", IN_ACME],
    ["Projects/Acme/.trash/a.txt", IN_ACME],
    ["Projects/Acme/stray/a.txt", IN_ACME],
    ["Projects/Acme/README.md", IN_ACME],
    [`${JOB}/.git`, IN_ACME],
    [`${JOB}/.GIT/a.txt`, IN_ACME],
    ["Projects/Acme/docs/.git/a.txt", IN_ACME],
  ])("is out of reach as %s", async (to, why) => {
    const { file } = await withMail()
    const error = await refusedSort(file, [{ from: FROM, to }])
    expect([error.code, error.message]).toEqual(["forbidden", `"${to}" ${why}`])
    expect(error.details).toEqual({ reason: "out_of_reach", ...(why === IN_ACME && { kept: ["docs"] }) })
  })

  test("is out of reach in a draft at the root where those are closed, whatever lies there", async () => {
    const { file } = await withMail()
    const options = { clearance: "public", open_places: ["inbox"] }
    for (const to of ["drafts/job/a.txt", "drafts/nothing/a.txt"]) {
      const error = await refusedSort(file, [{ from: FROM, to, wider_audience: "private" }], options)
      expect(error.message).toBe(`"${to}" ${NOWHERE}`)
    }
  })

  test("goes into a draft of a project for which the layout names no kept folder", async () => {
    const { root, file } = await deskOf([{ name: "Projects" }], ["Projects/Garden/drafts/job"])
    await put(root, FROM)
    const to = "Projects/Garden/docs/a.txt"
    const kept = await refusedSort(file, [{ from: FROM, to }])
    expect([kept.message, kept.details]).toEqual([
      `"${to}" ${NOWHERE} The layout names no folder of "Projects/Garden" whose files are kept.`,
      { reason: "out_of_reach" },
    ])
    const result = await sort(file, [{ from: FROM, to: "Projects/Garden/drafts/job/a.txt" }])
    expect(result.destination).toBe("Projects/Garden/drafts/job")
  })

  test.each([
    [`${JOB}/.DS_Store`, "has a name that the system gives to files of its own"],
    [`${JOB}/sub/THUMBS.DB`, "has a name that the system gives to files of its own"],
    [`${JOB}/a `, "holds a name that cannot be given"],
    [`${JOB}/ new /a`, "holds a name that cannot be given"],
  ])("refuses the name %j as a kept folder does", async (to, why) => {
    const { root, file } = await withMail()
    expect((await refusedSort(file, [{ from: FROM, to }])).message).toContain(why)
    expect(await namesIn(root, JOB)).toEqual([])
  })

  test("is read as a path from the desk's root, and so is from", async () => {
    const { file } = await withMail()
    for (const asked of [
      { from: `../${FROM}`, to: TO },
      { from: "inbox/mail/x/y/../a.txt", to: TO },
      { from: FROM, to: `${JOB}/../a.txt` },
      { from: FROM, to: `/${TO}` },
    ]) {
      expect((await refusedSort(file, [asked])).code).toBe("invalid_argument")
    }
  })

  test("is not looked at while another path of the call is out of reach", async () => {
    const { file } = await withMail()
    const asked = [
      { from: "inbox/mail/missing", to: "Projects/Acme/drafts/unopened/a" },
      { from: "inbox/mail", to: "inbox/b" },
    ]
    const error = await refusedSort(file, asked)
    expect([error.code, error.details]).toEqual(["forbidden", { reason: "out_of_reach" }])
  })
})
