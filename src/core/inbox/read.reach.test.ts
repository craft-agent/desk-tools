import { afterEach, describe, expect, test } from "bun:test"
import { rm, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { HIDDEN, put } from "../drafts/read.testing"
import { refusal } from "../layout/desk.testing"
import { makeFolders, removeTemporaryFolders, withMode } from "../layout/load.testing"
import { inboxDesk, LETTER, list, LOOSE, pathsOf, PHOTOS, threeItems, view } from "./read.testing"

afterEach(removeTemporaryFolders)

const unlessRoot = test.skipIf(process.getuid?.() === 0)

/** A caller that sees neither the inbox nor the drafts at the root. */
const CLOSED = { clearance: "public" }

const outOfReach = (path: string) => ({
  code: "forbidden",
  message: `"${path}" is out of reach. Give the path of an item as the list gives it.`,
  details: { reason: "out_of_reach" },
})

describe("desk_inbox_read view on a path", () => {
  test.each(["", "/inbox/loose.pdf", "inbox//x", "inbox/x/", "inbox/./x", "inbox/../drafts", "..", "inbox/a\0"])(
    "takes %j for no path",
    async (path) => {
      const { file } = await threeItems()
      expect(await refusal(view(file, path))).toEqual({
        code: "invalid_argument",
        message: `"${path}" is no path from the desk's root, with "/" between the names.`,
        details: undefined,
      })
    },
  )

  test.each([
    "inbox",
    "inbox/mail",
    "inbox/web",
    "inbox/chat/photos/a",
    "inbox/mail/letter.eml/x",
    "inbox/.trash",
    "inbox/.TRASH/1",
    "inbox/.trash/1/item",
    "drafts/20260401-job",
    "drafts/mail/letter.eml",
    "Projects",
    "Projects/Acme",
    "Projects/Acme/inbox/x",
    "elsewhere/x",
  ])("takes %j for out of reach", async (path) => {
    const { root, file } = await threeItems()
    await put(root, "inbox/.trash/1/item", 1)
    expect(await refusal(view(file, path))).toEqual(outOfReach(path))
  })

  test("takes every path for out of reach where the inbox is closed, whatever lies there", async () => {
    const { file } = await threeItems()
    for (const path of [LETTER, LOOSE, PHOTOS, "inbox/mail", "inbox/none", "inbox/none/none"]) {
      expect(await refusal(view(file, path, {}, CLOSED))).toEqual(outOfReach(path))
    }
  })

  test("answers for a hidden project as for one that nobody has", async () => {
    const { file } = await threeItems()
    const answer = async (name: string, rest: string, options = {}) => {
      const told = await refusal(view(file, `Projects/${name}${rest}`, {}, options))
      return JSON.stringify(told).replaceAll(name, "<name>")
    }
    for (const rest of ["", "/inbox", "/inbox/x", "/drafts/x", "/a/b/c"]) {
      for (const options of [{}, { clearance: "public" }]) {
        const told = await answer("Nobody Has", rest, options)
        expect(told).toContain("unknown_project")
        expect(await answer(HIDDEN, rest, options)).toBe(told)
      }
    }
  })

  test("goes through neither a source nor an inbox that is a link", async () => {
    const { root, file } = await threeItems()
    await symlink("mail", join(root, "inbox/linked"))
    expect(await refusal(view(file, "inbox/linked/letter.eml"))).toEqual(outOfReach("inbox/linked/letter.eml"))
    await makeFolders(root, "elsewhere")
    await rm(join(root, "inbox"), { recursive: true })
    await symlink("elsewhere", join(root, "inbox"))
    for (const path of ["inbox/x", "inbox/mail/x"]) {
      expect(await refusal(view(file, path))).toEqual(outOfReach(path))
    }
  })
})

describe("desk_inbox_read on a closed inbox", () => {
  const closed = {
    items: [],
    totals: { items: 0, files: 0, bytes: 0, holds_instructions: 0, incomplete: 0 },
    sources: [],
    sources_total: 0,
    unread: [],
    unread_total: 0,
    left_out: ["inbox"],
    overdue_after_days: null,
  }

  test("gives nothing and refuses no source, whatever lies there", async () => {
    const { root, file } = await threeItems()
    const answers = async () => {
      for (const args of [{}, { no_source: true }, { source: "mail" }, { source: "none" }]) {
        expect(await list(file, args, CLOSED)).toStrictEqual({ root, ...closed })
      }
    }
    await answers()
    await rm(join(root, "inbox"), { recursive: true })
    await answers()
    await writeFile(join(root, "inbox"), "")
    await answers()
  })

  test("opens with open_places", async () => {
    const { file } = await threeItems()
    expect(pathsOf(await list(file, {}, { ...CLOSED, open_places: ["inbox"] }))).toEqual([PHOTOS, LETTER, LOOSE])
  })
})

describe("desk_inbox_read on what cannot be read", () => {
  unlessRoot("names a source's folder that cannot be listed", async () => {
    const { root, file } = await threeItems()
    await withMode(join(root, "inbox/mail"), 0o000, async () => {
      const result = await list(file)
      expect(result).toMatchObject({ unread: ["inbox/mail"], unread_total: 1 })
      expect(pathsOf(result)).toEqual([PHOTOS, LOOSE])
      expect(await refusal(view(file, LETTER))).toEqual({
        code: "forbidden",
        message: `There is no permission to look at "${LETTER}".`,
        details: { reason: "unreadable" },
      })
    })
  })

  unlessRoot.each([
    ["listed", 0o000],
    ["looked into", 0o400],
  ])("names an inbox that cannot be %s", async (_what, mode) => {
    const { root, file } = await inboxDesk()
    await put(root, LOOSE, 1)
    await withMode(join(root, "inbox"), mode, async () => {
      expect(await list(file)).toMatchObject({ items: [], unread: ["inbox"], unread_total: 1 })
      expect(await refusal(view(file, LOOSE))).toMatchObject({ details: { reason: "unreadable" } })
    })
  })

  unlessRoot("counts an item that holds such a folder as incomplete", async () => {
    const { root, file } = await threeItems()
    await makeFolders(root, `${PHOTOS}/locked`)
    await withMode(join(root, PHOTOS, "locked"), 0o000, async () => {
      expect(await list(file)).toMatchObject({ unread: [`${PHOTOS}/locked`], totals: { incomplete: 1 } })
      expect(await view(file, PHOTOS)).toMatchObject({ incomplete: true, unread: [`${PHOTOS}/locked`] })
    })
  })
})
