import { afterEach, describe, expect, test } from "bun:test"
import { chmod, symlink } from "node:fs/promises"
import { join } from "node:path"
import { refusal } from "../layout/desk.testing"
import { makeFolders, removeTemporaryFolders, withMode } from "../layout/load.testing"
import { draftsDesk, HIDDEN, list, pathsOf, put, view } from "./read.testing"

afterEach(removeTemporaryFolders)

const unlessRoot = test.skipIf(process.getuid?.() === 0)

const noPath = (path: string) => ({
  code: "invalid_argument",
  message: `"${path}" is no path from the desk's root, with "/" between the names.`,
  details: undefined,
})
const outOfReach = (path: string) => ({
  code: "forbidden",
  message: `"${path}" is out of reach. Give the path of a draft as the list gives it.`,
  details: { reason: "out_of_reach" },
})
const unknownItem = (path: string) => ({
  code: "not_found",
  message: `There is no draft "${path}".`,
  details: { reason: "unknown_item" },
})

async function filledDesk() {
  const desk = await draftsDesk(["inbox/mail", "Projects/Acme/docs/x", "Home/Garden/drafts"])
  await put(desk.root, "Projects/Acme/drafts/job/inner/a", 1)
  await put(desk.root, "drafts/job/a", 1)
  await put(desk.root, "drafts/.DS_Store", 1)
  await put(desk.root, `Projects/${HIDDEN}/drafts/pitch/a`, 1)
  return desk
}

describe("desk_draft_read view on a path", () => {
  test.each(["", "/drafts/job", "drafts//job", "drafts/job/", "drafts/./job", "drafts/../job", ".", "..", "a/\0"])(
    "takes %j for no path",
    async (path) => {
      const { file } = await filledDesk()
      expect(await refusal(view(file, path))).toEqual(noPath(path))
    },
  )

  test.each([
    "drafts",
    "inbox/mail",
    "Projects",
    "Projects/Acme",
    "Projects/Acme/drafts",
    "Projects/Acme/docs/x",
    "Projects/Acme/drafts/job/inner",
    "drafts/job/a",
    "drafts/job/none",
    "elsewhere/job",
    "Nowhere/Acme/drafts/job",
  ])("takes %j for out of reach", async (path) => {
    const { file } = await filledDesk()
    expect(await refusal(view(file, path))).toEqual(outOfReach(path))
  })

  test("takes the drafts at the root for out of reach where the caller may not see them", async () => {
    const { file } = await filledDesk()
    for (const path of ["drafts/job", "drafts/none"]) {
      expect(await refusal(view(file, path, {}, { clearance: "public" }))).toEqual(outOfReach(path))
    }
  })

  test("answers for a hidden project as for one that nobody has", async () => {
    const { file } = await filledDesk()
    const answer = async (name: string, rest: string) => {
      const told = await refusal(view(file, `Projects/${name}${rest}`))
      return JSON.stringify(told).replaceAll(name, "<name>")
    }
    for (const rest of ["", "/drafts/pitch", "/drafts/none", "/drafts", "/docs/x", "/drafts/pitch/a"]) {
      const told = await answer("Nobody Has", rest)
      expect(told).toContain("unknown_project")
      expect(await answer(HIDDEN, rest)).toBe(told)
    }
  })

  test("takes what is not there for no draft", async () => {
    const { file } = await filledDesk()
    for (const path of [
      "drafts/none",
      "drafts/.DS_Store",
      "Home/Garden/drafts/none",
      "Projects/Ledger/drafts/none",
      `drafts/${"long".repeat(100)}`,
    ]) {
      expect(await refusal(view(file, path))).toEqual(unknownItem(path))
    }
  })

  test("does not go through a drafts folder that is a link", async () => {
    const { root, file } = await filledDesk()
    await symlink("../Acme/drafts", join(root, "Projects/Ledger/drafts"))
    for (const path of ["Projects/Ledger/drafts/job", "Projects/Ledger/drafts/none"]) {
      expect(await refusal(view(file, path))).toEqual(outOfReach(path))
    }
  })
})

describe("desk_draft_read on what cannot be entered or read", () => {
  test("names a drafts folder that is a link or a file, and lists nothing of it", async () => {
    const { root, file } = await filledDesk()
    await symlink("../Acme/drafts", join(root, "Projects/Ledger/drafts"))
    await put(root, `Home/Other/drafts`, 1)
    const result = await list(file)
    expect(result).toMatchObject({ unread: ["Home/Other/drafts", "Projects/Ledger/drafts"], unread_total: 2 })
    expect(pathsOf(result).sort()).toEqual(["Projects/Acme/drafts/job", "drafts/job"])
    expect((await list(file, { project: "Ledger" })).unread).toEqual(["Projects/Ledger/drafts"])
  })

  test("says nothing of a hidden project's drafts, whatever lies there", async () => {
    const { root, file } = await filledDesk()
    await makeFolders(root, "elsewhere")
    await symlink("../../elsewhere", join(root, `Projects/${HIDDEN}/drafts/out`))
    const result = await list(file)
    expect(JSON.stringify(result)).not.toContain(HIDDEN)
    expect(result).toMatchObject({ totals: { drafts: 2 }, unread: [], left_out: ["Projects"] })
  })

  unlessRoot("counts a draft that cannot be listed as incomplete", async () => {
    const { root, file } = await filledDesk()
    await withMode(join(root, "drafts/job"), 0o000, async () => {
      const result = await list(file, { no_project: true }, { draft_idle_days: 1 })
      expect(result).toMatchObject({ unread: ["drafts/job"], unread_total: 1, totals: { incomplete: 1 } })
      expect(await view(file, "drafts/job")).toMatchObject({ incomplete: true, unread: ["drafts/job"] })
    })
  })

  unlessRoot.each([
    ["listed", 0o000],
    ["looked into", 0o400],
  ])("names a drafts folder that cannot be %s", async (_what, mode) => {
    const { root, file } = await filledDesk()
    await withMode(join(root, "drafts"), mode, async () => {
      const result = await list(file)
      expect(result).toMatchObject({ unread: ["drafts"], unread_total: 1 })
      expect(pathsOf(result)).toEqual(["Projects/Acme/drafts/job"])
      expect(await refusal(view(file, "drafts/job"))).toEqual({
        code: "forbidden",
        message: 'There is no permission to look at "drafts/job".',
        details: { reason: "unreadable" },
      })
    })
  })

  unlessRoot("names a seen area that cannot be listed", async () => {
    const { root, file } = await filledDesk()
    await withMode(join(root, "Home"), 0o000, async () => {
      expect(await list(file)).toMatchObject({ unread: ["Home"], unread_total: 1 })
    })
  })

  unlessRoot("names the first 50 folders that were not read, and counts them all", async () => {
    const { root, file } = await filledDesk()
    const names = Array.from({ length: 60 }, (_, index) => `drafts/job/${String(index).padStart(2, "0")}`)
    await makeFolders(root, ...names)
    for (const name of names) await chmod(join(root, name), 0o000)
    try {
      const result = await list(file)
      expect(result.unread).toEqual(names.slice(0, 50))
      expect(result.unread_total).toBe(60)
    } finally {
      for (const name of names) await chmod(join(root, name), 0o700)
    }
  })
})
