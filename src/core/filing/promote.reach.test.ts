import { afterEach, describe, expect, test } from "bun:test"
import { link, mkdir, symlink } from "node:fs/promises"
import { join } from "node:path"
import { gitForm } from "../items/read.testing"
import { deskOf, removeTemporaryFolders } from "../layout/load.testing"
import { DRAFTS, HIDDEN, namesIn, put, writesDesk } from "../writes/writes.testing"
import { DOCS, reasonsKept, refusedKeep } from "./promote.testing"

afterEach(removeTemporaryFolders)

const FROM = `${DRAFTS}/job/a.txt`
const TO = `${DOCS}/a.txt`

const OUT_OF_A_DRAFT = "is out of reach. Give the path of something that lies in a draft, not of the draft itself."
const NO_PROJECT =
  "is out of reach. Give the path that the item gets, its name included: a project, one of its kept folders and what comes below."
const NOT_KEPT =
  'is out of reach. In "Projects/Acme" files are kept below: docs. Give the path that the item gets there, its name included.'

async function withDraft() {
  const desk = await writesDesk()
  await put(desk.root, FROM, "a")
  return desk
}

describe("a from that is judged by its name", () => {
  test.each([
    "drafts",
    "drafts/job",
    DRAFTS,
    `${DRAFTS}/job`,
    `${DRAFTS}/job/.git`,
    `${DRAFTS}/job/.GIT/config`,
    `${DOCS}/a.txt`,
    "Projects/Acme/stray",
    "Projects/Acme/.trash/x/item/a.txt",
    "Projects/Acme",
    "Projects",
    "inbox/a.pdf",
    "inbox/scans/a.pdf",
    "note.txt",
    "elsewhere/drafts/job/a.txt",
  ])("is out of reach as %s", async (from) => {
    const { file } = await withDraft()
    const error = await refusedKeep(file, [{ from, to: TO }])
    expect([error.code, error.message, error.details]).toEqual([
      "forbidden",
      `"${from}" ${OUT_OF_A_DRAFT}`,
      { reason: "out_of_reach" },
    ])
  })

  test("is out of reach at the root where the drafts there are hidden", async () => {
    const { root, file } = await withDraft()
    await put(root, "drafts/job/a.txt")
    const asked = [{ from: "drafts/job/a.txt", to: TO }]
    expect(await reasonsKept(file, asked, { clearance: "public" })).toContain("out_of_reach")
  })
})

describe("a to that is judged by its name", () => {
  test.each([
    ["drafts/job/a.txt", NO_PROJECT],
    ["inbox/a.txt", NO_PROJECT],
    ["elsewhere/docs/a.txt", NO_PROJECT],
    ["Projects", NO_PROJECT],
    ["Projects/Acme", NOT_KEPT],
    [DOCS, NOT_KEPT],
    [`${DRAFTS}/other/a.txt`, NOT_KEPT],
    ["Projects/Acme/.trash/a.txt", NOT_KEPT],
    ["Projects/Acme/stray/a.txt", NOT_KEPT],
    ["Projects/Acme/README.md", NOT_KEPT],
    [`${DOCS}/.git/a.txt`, NOT_KEPT],
    [`${DOCS}/sub/.Git`, NOT_KEPT],
  ])("is out of reach as %s", async (to, why) => {
    const { file } = await withDraft()
    const error = await refusedKeep(file, [{ from: FROM, to }])
    expect([error.code, error.message, (error.details as any).reason]).toEqual([
      "forbidden",
      `"${to}" ${why}`,
      "out_of_reach",
    ])
    expect((error.details as any).kept).toEqual(why === NOT_KEPT ? ["docs"] : undefined)
  })

  test("names no file of the system, in any case", async () => {
    const { file } = await withDraft()
    for (const name of [".DS_Store", ".ds_STORE", "THUMBS.DB"]) {
      const error = await refusedKeep(file, [{ from: FROM, to: `${DOCS}/${name}` }])
      expect(error.message).toBe(
        `"${DOCS}/${name}" has a name that the system gives to files of its own, which no list shows. Choose another.`,
      )
    }
  })

  test("is out of reach in a project for which the layout names no kept folder", async () => {
    const { root, file } = await deskOf([{ name: "Projects" }], ["Projects/Garden"])
    await put(root, "Projects/Garden/drafts/job/a.txt")
    const to = "Projects/Garden/docs/a.txt"
    const error = await refusedKeep(file, [{ from: "Projects/Garden/drafts/job/a.txt", to }])
    expect(error.message).toBe(
      `"${to}" is out of reach: the layout names no folder of "Projects/Garden" whose files are kept. Ask the person to name one there.`,
    )
  })

  test("is read as a path from the desk's root", async () => {
    const { file } = await withDraft()
    for (const asked of [
      { from: `../${FROM}`, to: TO },
      { from: FROM, to: `${DOCS}/../a.txt` },
      { from: FROM, to: `/${TO}` },
    ]) {
      expect((await refusedKeep(file, [asked])).code).toBe("invalid_argument")
    }
  })

  test("gives the answer for a hidden project that it gives for one nobody has, on either side", async () => {
    const { root, file } = await withDraft()
    await put(root, `Projects/${HIDDEN}/drafts/job/a.txt`)
    const answersFor = async (project: string) => {
      const asked = [
        { from: `Projects/${project}/drafts/job/a.txt`, to: TO },
        { from: FROM, to: `Projects/${project}/docs/a.txt` },
      ]
      const together = await refusedKeep(file, asked)
      const alone = await Promise.all(asked.map((one) => refusedKeep(file, [one])))
      return JSON.stringify(
        [together, ...alone].map(({ code, message, details }) => [code, message, details]),
      ).replaceAll(project, "X")
    }
    expect(await answersFor(HIDDEN)).toBe(await answersFor("Nobody"))
    expect(await answersFor(HIDDEN)).not.toContain(HIDDEN)
    expect(await answersFor(HIDDEN)).toContain("unknown_project")
  })
})

describe("a path that is looked at", () => {
  test("is not looked at while another one of the call is out of reach", async () => {
    const { root, file } = await withDraft()
    await put(root, TO, "taken")
    const asked = [
      { from: `${DRAFTS}/job/missing`, to: TO },
      { from: `${DRAFTS}/job`, to: `${DOCS}/b` },
    ]
    const error = await refusedKeep(file, asked)
    expect([error.code, error.details]).toEqual(["forbidden", { reason: "out_of_reach" }])
  })

  test("has its sources judged before any destination", async () => {
    const { root, file } = await withDraft()
    await put(root, TO, "taken")
    const asked = [
      { from: `${DRAFTS}/job/missing`, to: `${DOCS}/b` },
      { from: FROM, to: TO },
    ]
    expect(await reasonsKept(file, asked)).toEqual(["unknown_item"])
  })

  test.each([`${DRAFTS}/job/missing`, `${DRAFTS}/gone/a.txt`, `${DRAFTS}/job/a.txt/inside`, `${DRAFTS}/job/.DS_Store`])(
    "names no item as %s",
    async (from) => {
      const { root, file } = await withDraft()
      await put(root, `${DRAFTS}/job/.DS_Store`)
      const error = await refusedKeep(file, [{ from, to: TO }])
      expect([error.code, error.details]).toEqual(["not_found", { reason: "unknown_item" }])
    },
  )

  test("reaches no source through a link or into a repository", async () => {
    const { root, file } = await withDraft()
    await put(root, "shelf/a.txt")
    await symlink(join(root, "shelf"), join(root, `${DRAFTS}/job/shelf`))
    await symlink(join(root, "shelf"), join(root, `${DRAFTS}/linked`))
    await put(root, `${DRAFTS}/job/repo/a.txt`)
    await gitForm(root, `${DRAFTS}/job/repo/.git`)
    for (const from of [`${DRAFTS}/job/shelf/a.txt`, `${DRAFTS}/linked/a.txt`, `${DRAFTS}/job/repo/a.txt`]) {
      const error = await refusedKeep(file, [{ from, to: TO }])
      expect([error.message, error.details]).toEqual([`"${from}" ${OUT_OF_A_DRAFT}`, { reason: "out_of_reach" }])
    }
  })

  test("reaches no destination through a link, into a repository or through a file", async () => {
    const { root, file } = await withDraft()
    await mkdir(join(root, "shelf"))
    await put(root, `${DOCS}/repo/a.txt`)
    await gitForm(root, `${DOCS}/repo/.git`)
    await symlink(join(root, "shelf"), join(root, `${DOCS}/shelf`))
    await put(root, `${DOCS}/plain`)
    for (const to of [`${DOCS}/shelf/a.txt`, `${DOCS}/repo/b.txt`, `${DOCS}/plain/a.txt`]) {
      const error = await refusedKeep(file, [{ from: FROM, to }])
      expect([error.message, error.details]).toEqual([
        `"${to}" is out of reach: the way there goes through a link, a repository or something that is no folder.`,
        { reason: "out_of_reach" },
      ])
    }
    expect(await namesIn(root, "shelf")).toEqual([])
  })

  test.each(["link", "repository"])("reaches nothing through a kept folder that is a %s", async (kind) => {
    const { root, file } = await withDraft()
    await mkdir(join(root, "shelf"))
    if (kind === "link") await symlink(join(root, "shelf"), join(root, DOCS))
    else await gitForm(root, `${DOCS}/.git`)
    expect(await reasonsKept(file, [{ from: FROM, to: TO }])).toEqual(["out_of_reach"])
    expect(await namesIn(root, "shelf")).toEqual([])
  })
})

describe("items that touch each other", () => {
  test("are one source, or one inside another, or one file under two names", async () => {
    const { root, file } = await withDraft()
    await link(join(root, FROM), join(root, `${DRAFTS}/job/second`))
    await put(root, `${DRAFTS}/job/sub/b.txt`)
    const pairs = [
      [FROM, FROM],
      [`${DRAFTS}/job/sub`, `${DRAFTS}/job/sub/b.txt`],
      [`${DRAFTS}/job/sub/b.txt`, `${DRAFTS}/job/sub`],
      [FROM, `${DRAFTS}/job/second`],
    ]
    for (const [first, second] of pairs) {
      const asked = [
        { from: first!, to: `${DOCS}/one` },
        { from: second!, to: `${DOCS}/two` },
      ]
      expect(await reasonsKept(file, asked)).toEqual(["overlap"])
    }
  })

  test("go to one place, or one into the other", async () => {
    const { root, file } = await withDraft()
    await put(root, `${DRAFTS}/job/b.txt`)
    const pairs = [
      [`${DOCS}/x`, `${DOCS}/x`],
      [`${DOCS}/x`, `${DOCS}/X`],
      [`${DOCS}/x`, `${DOCS}/x/y`],
      [`${DOCS}/x/y`, `${DOCS}/x`],
    ]
    for (const [first, second] of pairs) {
      const asked = [
        { from: FROM, to: first! },
        { from: `${DRAFTS}/job/b.txt`, to: second! },
      ]
      expect(await reasonsKept(file, asked)).toEqual(["overlap"])
    }
    expect(await namesIn(root, "Projects/Acme")).toEqual(["drafts"])
  })
})
