import { afterEach, describe, expect, spyOn, test } from "bun:test"
import { symlink } from "node:fs/promises"
import { join } from "node:path"
import { walkBudget } from "../items/walk"
import { layoutFile, makeFolders, readyLayout, removeTemporaryFolders, smallest } from "../layout/load.testing"
import { findClones } from "./clones"
import { clone, place, shownClones } from "./clones.testing"
import * as places from "./places"

afterEach(removeTemporaryFolders)

/** A desk with a clone in one of its projects, and beside it a folder of clones. */
async function around() {
  const { at: top } = await place()
  const [desk, code] = [join(top, "desk"), join(top, "code")]
  await makeFolders(top, "desk/Projects/Acme", "code")
  await clone(desk, "Projects/Acme/held")
  await clone(code, "shop")
  return { top, desk, code }
}

const placeOf = (at: string) => ({ given: at, at })

describe("findClones and the desk", () => {
  test("names a place that leads there, and searches the others", async () => {
    const { top, desk, code } = await around()
    await symlink(desk, join(top, "way"))
    const way = join(top, "way", "Projects")
    const found = await findClones([placeOf(way), placeOf(code)], desk)
    expect([shownClones(code, found), found.unread]).toEqual([["shop github.com/acme/shop"], [way]])
  })

  test("does not follow a link to it that a place holds", async () => {
    const { desk, code } = await around()
    await symlink(desk, join(code, "desk"))
    const found = await findClones([placeOf(code)], desk)
    expect([shownClones(code, found), found.unread]).toEqual([["shop github.com/acme/shop"], []])
  })

  test("tells a place that leads there where the desk is behind a link", async () => {
    const { top, desk, code } = await around()
    const way = join(top, "way")
    await symlink(desk, way)
    await symlink(join(desk, "Projects"), join(code, "projects"))
    const clones = [join(code, "projects"), code]
    const layout = await readyLayout(await layoutFile(smallest(way, { clones })))
    const found = await findClones(layout.clones, layout.root)
    expect([shownClones(code, found), found.unread]).toEqual([["shop github.com/acme/shop"], [clones[0]!]])
  })

  test("takes the time to reach a place out of its budget", async () => {
    const { desk, code } = await around()
    const slow = spyOn(places, "reachedPlace").mockImplementation(async (path) => {
      await Bun.sleep(40)
      return path
    })
    try {
      const budget = walkBudget({ entries: 100, ms: 20 })
      const found = await findClones([placeOf(code), placeOf(desk)], desk, undefined, budget)
      expect(found).toEqual({ clones: [], unread: [], incomplete: true })
      expect(slow).toHaveBeenCalledTimes(1)
    } finally {
      slow.mockRestore()
    }
  })
})
