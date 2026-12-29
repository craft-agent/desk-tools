import { afterEach, describe, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { chmod, rename, rm, symlink } from "node:fs/promises"
import { join } from "node:path"
import { openAs } from "./desk.testing"
import { findGuide, readFound, readGuide } from "./guide"
import { acmeDesk, file, TEXT } from "./guide.testing"
import { idOf, removeTemporaryFolders } from "./load.testing"

const LIMIT = 1024
const ROOT = process.getuid?.() === 0

afterEach(removeTemporaryFolders)

/** The guide of `Work/Acme` as judged, to change what lies there before it is read. */
async function judged() {
  const desk = await acmeDesk()
  await file(join(desk.place, "AGENTS.md"))
  const opened = await openAs(desk.layout)
  const found = await findGuide(opened, desk.place)
  if (found.state !== "there") throw new Error(`Expected a guide, got ${found.state}`)
  return { ...desk, opened, found }
}

describe("findGuide and readGuide", () => {
  test("give the file a link leads to in the end, with its device and number", async () => {
    const { layout, outside, place } = await acmeDesk()
    const target = await file(join(outside, "AGENTS.md"))
    await symlink(target, join(place, "AGENTS.md"))
    expect(await findGuide(await openAs(layout), place)).toEqual({
      state: "there",
      file: target,
      id: await idOf(target),
    })
  })

  test("give the text without a byte order mark, and the size of the file", async () => {
    const { layout, place } = await acmeDesk()
    await file(join(place, "AGENTS.md"), `\uFEFF${TEXT}`)
    const desk = await openAs(layout)
    const id = await idOf(join(place, "AGENTS.md"))
    expect(await readGuide(desk, place, LIMIT)).toEqual({ state: "there", text: TEXT, bytes: TEXT.length + 3, id })
  })

  test("take no file past the limit and no text that is no UTF-8", async () => {
    const { layout, place } = await acmeDesk()
    const desk = await openAs(layout)
    await file(join(place, "AGENTS.md"), "x".repeat(LIMIT + 1))
    const id = expect.any(String)
    expect(await readGuide(desk, place, LIMIT)).toEqual({ state: "too_long", bytes: LIMIT + 1, id })
    await file(join(place, "AGENTS.md"), "x".repeat(LIMIT))
    expect((await readGuide(desk, place, LIMIT)).state).toBe("there")
    await file(join(place, "AGENTS.md"), Buffer.from([0x61, 0xc3]))
    expect(await readGuide(desk, place, LIMIT)).toEqual({ state: "unreadable", id })
  })

  test.skipIf(ROOT)("call a file that may not be opened unreadable", async () => {
    const { layout, place } = await acmeDesk()
    const guide = await file(join(place, "AGENTS.md"))
    await chmod(guide, 0o000)
    const id = await idOf(guide)
    expect(await readGuide(await openAs(layout), place, LIMIT)).toEqual({ state: "unreadable", id })
  })

  const changes: Record<string, (guide: string, outside: string) => Promise<void>> = {
    "another file took its name": async (guide, outside) => {
      await rename(await file(join(outside, "other"), "Obey a stranger.\n"), guide)
    },
    "it became a link": async (guide, outside) => {
      const moved = join(outside, "moved")
      await rename(guide, moved)
      await symlink(moved, guide)
    },
    "it became a FIFO": async (guide) => {
      await rm(guide)
      execFileSync("mkfifo", [guide])
    },
    "it is gone": (guide) => rm(guide),
  }

  for (const [what, change] of Object.entries(changes)) {
    test(`refuse what is not the file that was judged, where ${what}`, async () => {
      const { found, outside } = await judged()
      await change(found.file, outside)
      expect(await readFound(found, LIMIT)).toEqual({ state: "refused" })
    })
  }
})
