import { afterEach, describe, expect, test } from "bun:test"
import { rm, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders } from "../layout/load.testing"
import { walkBudget } from "../items/walk"
import { movablesAt, type Movable } from "../writes/reach"
import { lookAll, WRITE_LIMITS } from "../writes/look"
import { openAs, refusal } from "../layout/desk.testing"
import { systemError } from "../moves/moves.testing"
import { runItems } from "../writes/run"
import { add, answering, DRAFTS, namesIn, put, tool, writesDesk } from "../writes/writes.testing"

afterEach(removeTemporaryFolders)

const PATHS = [`${DRAFTS}/a.txt`, `${DRAFTS}/b.txt`, `${DRAFTS}/c.txt`]

const trashesOf = ({ home }: Movable) => [home.trash]

async function threeFiles() {
  const desk = await writesDesk()
  for (const path of PATHS) await put(desk.root, path, path)
  return desk
}

describe("a change between the check and the run", () => {
  test("stops that item as stale, and the others go", async () => {
    const { root, file } = await threeFiles()
    const confirm = answering(() => writeFile(join(root, PATHS[1]!), "changed"))
    const result = await add(file, PATHS, {}, { confirm })
    expect(result.discarded.map(({ path }: any) => path)).toEqual([PATHS[0], PATHS[2]])
    expect(result.totals.items).toBe(2)
    expect(result.errors).toEqual({
      [PATHS[1]!]: `stale: "${PATHS[1]}" changed while it was being moved, or is gone. Look at it again, then repeat the call.`,
    })
    expect(await namesIn(root, DRAFTS)).toEqual(["b.txt"])
  })

  test("fails a call that moves nothing, with the code of the first error and all of them", async () => {
    const { root, file } = await threeFiles()
    const confirm = answering(async () => {
      await rm(join(root, PATHS[0]!))
      await writeFile(join(root, PATHS[1]!), "changed")
    })
    const found = await refusal(add(file, PATHS.slice(0, 2), {}, { confirm }))
    expect(found.code).toBe("stale")
    expect(Object.keys((found.details as { errors: object }).errors)).toEqual(PATHS.slice(0, 2))
    expect(await namesIn(root, "Projects/Acme")).toEqual(["drafts"])
  })

  test("tells of a failure of the move under its path", async () => {
    const { root, file } = await threeFiles()
    await put(root, "inbox/x.pdf")
    const confirm = answering(() => symlink("nowhere", join(root, "inbox/.trash")))
    const result = await add(file, [PATHS[0]!, "inbox/x.pdf"], {}, { confirm })
    expect(result.discarded).toHaveLength(1)
    expect(result.errors["inbox/x.pdf"]).toStartWith('forbidden: The trash "inbox/.trash" is no folder of its own.')
  })
})

describe("the form of an MCP client", () => {
  test("says what the prompt says, and nothing moves where it is declined", async () => {
    const { root, file } = await threeFiles()
    const asked: unknown[] = []
    const confirm = async (request: unknown) => {
      asked.push(request)
      return false
    }
    await expect(add(file, PATHS, {}, { confirm })).rejects.toMatchObject({ code: "declined" })
    expect(asked).toEqual([
      {
        tool: tool.id,
        message: [
          "About to move several items into the trash",
          "Count: 3",
          "Way back: restorable until a person empties the trash",
          "Size: 78 B in 3 files",
          "",
          `${DRAFTS}/`,
          "  a.txt  26 B",
          "  b.txt  26 B",
          "  c.txt  26 B",
        ].join("\n"),
      },
    ])
    expect(await namesIn(root, DRAFTS)).toEqual(["a.txt", "b.txt", "c.txt"])
    expect(await namesIn(root, "Projects/Acme")).toEqual(["drafts"])
  })
})

describe("the run of the items", () => {
  async function looked() {
    const { root, file } = await threeFiles()
    const items = await movablesAt(await openAs(file), PATHS)
    return { root, items: await lookAll(items, PATHS) }
  }

  test("stops before the next item where the call is cancelled, never in one", async () => {
    const { items } = await looked()
    const controller = new AbortController()
    const moved: string[] = []
    const run = runItems(items, controller.signal, trashesOf, async ({ path }) => {
      controller.abort()
      await Bun.sleep(1)
      moved.push(path)
      return path
    })
    await expect(run).rejects.toThrow(expect.objectContaining({ name: "AbortError" }))
    expect(moved).toEqual([PATHS[0]!])
  })

  test("goes on after a failure of the system, and gives its code and none of its words", async () => {
    const { items } = await looked()
    const result = await runItems(items, undefined, trashesOf, async ({ path }) => {
      if (path === PATHS[0]) throw systemError("EIO", "at /a/way/outside")
      return path
    })
    expect(result).toEqual({
      done: PATHS.slice(1),
      errors: { [PATHS[0]!]: `upstream_error: "${PATHS[0]}" could not be moved: EIO.` },
    })
  })

  test("looks through every item again with one budget", async () => {
    const { items } = await looked()
    const limit = WRITE_LIMITS.entries
    WRITE_LIMITS.entries = 2
    try {
      const result = await runItems(items, undefined, trashesOf, async ({ path }) => path)
      expect(result.done).toEqual(PATHS.slice(0, 2))
      expect(result.errors![PATHS[2]!]).toStartWith("invalid_argument: The items hold more than 2 entries")
    } finally {
      WRITE_LIMITS.entries = limit
    }
    expect(walkBudget(WRITE_LIMITS).entries).toBe(limit)
  })
})
