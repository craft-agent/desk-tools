import { afterEach, describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { rename, symlink } from "node:fs/promises"
import { basename, join } from "node:path"
import { openAs, refusal } from "../layout/desk.testing"
import { makeFolders, removeTemporaryFolders } from "../layout/load.testing"
import { lookAll } from "./look"
import { movablesAt } from "./reach"
import { runItems } from "./run"
import { add, put, writesDesk } from "./writes.testing"

afterEach(removeTemporaryFolders)

const DRAFT_FILE = "Projects/Acme/drafts/job/a.txt"
const INBOX_FILE = "inbox/scans/a.pdf"
/** A name that lies beyond the link alone. */
const BEYOND = "secret-client"

/** Each folder on the way to an item, and the item. */
const SWAPPED = [
  ["the folder of a draft", "Projects/Acme/drafts/job", DRAFT_FILE],
  ["the drafts folder", "Projects/Acme/drafts", DRAFT_FILE],
  ["the project", "Projects/Acme", DRAFT_FILE],
  ["a source of the inbox", "inbox/scans", INBOX_FILE],
] as const

async function desk() {
  const made = await writesDesk(["away"])
  await put(made.root, DRAFT_FILE)
  await put(made.root, INBOX_FILE)
  return made
}

/** Puts a link where a folder was, to where it lies now with all it holds. */
async function swap(root: string, folder: string): Promise<void> {
  const moved = join(root, "away", basename(folder))
  await rename(join(root, folder), moved)
  await symlink(moved, join(root, folder))
}

const staleMessage = (path: string) =>
  `"${path}" changed while it was being moved, or is gone. Look at it again, then repeat the call.`

describe("a folder on the way that becomes a link to where the same file lies", () => {
  test.each(SWAPPED)("stops the item while the person is asked: %s", async (_, folder, item) => {
    const { root, file } = await desk()
    const confirm = async () => {
      await swap(root, folder)
      return true
    }
    await expect(add(file, [item], {}, { confirm })).rejects.toMatchObject({
      code: "stale",
      message: staleMessage(item),
    })
    expect(existsSync(join(root, item))).toBe(true)
  })

  test.each(SWAPPED)("stops the item between two of them: %s", async (_, folder, item) => {
    const { root, file } = await desk()
    const first = "Projects/Ledger/drafts/first"
    await put(root, first)
    const paths = [first, item]
    const items = await lookAll(await movablesAt(await openAs(file), paths), paths)
    const moved: string[] = []
    const trashesOf = ({ home }: (typeof items)[number]) => [home.trash]
    const result = await runItems(items, undefined, trashesOf, async ({ path }) => {
      moved.push(path)
      await swap(root, folder)
      return path
    })
    expect(moved).toEqual([first])
    expect(result.errors).toEqual({ [item]: `stale: ${staleMessage(item)}` })
  })

  test.each(SWAPPED)("is stale before its look, which tells nothing of what lies beyond: %s", async (_, folder) => {
    const { root, file } = await desk()
    const item = folder.startsWith("inbox") ? "inbox/scans/bundle" : "Projects/Acme/drafts/job/bundle"
    await put(root, `${item}/a`)
    const paths = [item]
    const items = await movablesAt(await openAs(file), paths)
    await swap(root, folder)
    // What a walk by way of the link would refuse the item for, by name.
    await put(root, `${item}/${BEYOND}/.git`, "gitdir: /elsewhere/.git/worktrees/x\n")
    const found = await refusal(lookAll(items, paths))
    expect([found.code, found.message]).toEqual(["stale", staleMessage(item)])
    expect(JSON.stringify(found)).not.toContain(BEYOND)
  })
})

test("a folder on the way that another one has taken the place of makes the item stale", async () => {
  const { root, file } = await desk()
  const paths = [DRAFT_FILE]
  const items = await movablesAt(await openAs(file), paths)
  await rename(join(root, "Projects/Acme/drafts/job"), join(root, "away/job"))
  await makeFolders(root, "Projects/Acme/drafts/job")
  await rename(join(root, "away/job/a.txt"), join(root, DRAFT_FILE))
  await expect(lookAll(items, paths)).rejects.toMatchObject({ code: "stale" })
})
