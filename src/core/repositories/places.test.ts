import { afterEach, describe, expect, test } from "bun:test"
import { symlink, writeFile } from "node:fs/promises"
import { join, parse } from "node:path"
import { makeFolders, removeTemporaryFolders, temporaryFolder, withMode } from "../layout/load.testing"
import { reachedPlace } from "./places"

afterEach(removeTemporaryFolders)

/** A desk with a project, and a folder beside it. */
async function around() {
  const top = await temporaryFolder()
  await makeFolders(top, "desk/Projects/Acme", "code/shop", "shut/code")
  return { top, desk: join(top, "desk"), code: join(top, "code") }
}

describe("a place for clones", () => {
  test("off the desk is reached by its real path", async () => {
    const { top, desk, code } = await around()
    await symlink(code, join(top, "link"))
    expect(await reachedPlace(code, desk)).toBe(code)
    expect(await reachedPlace(join(top, "link"), desk)).toBe(code)
    expect(await reachedPlace(join(top, "link", "shop"), desk)).toBe(join(code, "shop"))
  })

  test.each<[string, (top: string) => string]>([
    ["is the desk", (top) => join(top, "desk")],
    ["lies in it", (top) => join(top, "desk", "Projects", "Acme")],
    ["holds it", (top) => top],
    ["is the root of the file system, which holds it", (top) => parse(top).root],
  ])("is not reached where it %s by a link", async (_, target) => {
    const { top, desk, code } = await around()
    const way = join(code, "way")
    await symlink(target(top), way)
    expect(await reachedPlace(way, desk)).toBeUndefined()
  })

  test("is held against the desk also where that is given by a link", async () => {
    const { top, desk, code } = await around()
    await symlink(desk, join(top, "way"))
    expect(await reachedPlace(join(desk, "Projects"), join(top, "way"))).toBeUndefined()
    expect(await reachedPlace(code, join(top, "way"))).toBe(code)
  })

  test.each(["gone", "file", "loop", "shut/code"])("that is %s is not reached", async (name) => {
    const { top, desk } = await around()
    await writeFile(join(top, "file"), "")
    await symlink(join(top, "loop"), join(top, "loop"))
    await withMode(join(top, "shut"), 0o000, async () => {
      expect(await reachedPlace(join(top, name), desk)).toBeUndefined()
    })
  })

  test("is not reached where the desk is gone, so that none can be told from it", async () => {
    const { top, code } = await around()
    expect(await reachedPlace(code, join(top, "gone"))).toBeUndefined()
  })
})
