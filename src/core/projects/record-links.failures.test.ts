import { afterEach, describe, expect, spyOn, test } from "bun:test"
import { existsSync } from "node:fs"
import { mkdir } from "node:fs/promises"
import { ToolError } from "../errors"
import { removeTemporaryFolders, withMode } from "../layout/load.testing"
import { cloneOf, linksDesk } from "../links/links.testing"
import * as records from "../records/write"
import * as search from "../repositories/clones"
import { context } from "./calls.testing"
import { edit, execute, recordText } from "./edit.testing"
import { ensure } from "./ensure.testing"

afterEach(removeTemporaryFolders)

const ADDED = { project: "Acme", add_repositories: ["github.com/acme/shop"] }
const MADE = { area: "Projects", name: "Beta", repositories: ["github.com/acme/shop"] }

async function desk() {
  const made = await linksDesk({ "Projects/Acme": [] })
  await cloneOf(made.code, "shop", "acme/shop")
  return made
}

describe("a failure of the links after a record was written", () => {
  test("of one link is told by it", async () => {
    const { root, file, folderOf } = await desk()
    await mkdir(folderOf())
    await withMode(folderOf(), 0o500, async () => {
      const result = await edit(file, ADDED)
      expect(result.links).toEqual({ errors: { "Projects/Acme/repos/shop": "EACCES" }, in_order: 0 })
      expect(result.changed).toEqual(["repositories"])
    })
    expect(await recordText(root)).toContain("github.com/acme/shop")
  })

  test.each<[string, Error, string]>([
    ["a refusal", new ToolError("upstream_error", "The search broke."), "upstream_error: The search broke."],
    [
      "an error of the system, by its code alone",
      Object.assign(new Error("EIO: /secret/path"), { code: "EIO" }),
      "internal_error: EIO",
    ],
  ])("as a whole, %s, fails no call", async (_, error, told) => {
    const { root, file } = await desk()
    const spy = spyOn(search, "findClones").mockRejectedValue(error)
    try {
      const edited = await edit(file, ADDED)
      expect(edited.links).toEqual({ errors: { "*": told } })
      const ensured = await ensure(file, MADE)
      expect([ensured.recorded, ensured.links]).toEqual([true, { errors: { "*": told } }])
    } finally {
      spy.mockRestore()
    }
    expect(await recordText(root)).toContain("github.com/acme/shop")
  })

  test("is not looked for where the record was not written", async () => {
    const { file } = await desk()
    const failed = spyOn(records, "writeNewRecord").mockRejectedValue(new ToolError("upstream_error", "No."))
    const spy = spyOn(search, "findClones")
    try {
      const result = await ensure(file, MADE)
      expect([result.recorded, result.errors]).toEqual([false, { record: "upstream_error: No." }])
      expect(result).not.toHaveProperty("links")
      expect(spy).not.toHaveBeenCalled()
    } finally {
      failed.mockRestore()
      spy.mockRestore()
    }
  })
})

describe("a call that is cancelled once the record is written", () => {
  test("says so by its result, and leaves the links to the next one", async () => {
    const { root, file, folderOf } = await desk()
    const cancel = new AbortController()
    const found = search.findClones
    const spy = spyOn(search, "findClones").mockImplementation((...args) => {
      cancel.abort()
      return found(...args)
    })
    try {
      const result = await execute(file, ADDED, { ...context(file), signal: cancel.signal })
      expect([result.changed, result.links]).toEqual([["repositories"], undefined])
    } finally {
      spy.mockRestore()
    }
    expect(await recordText(root)).toContain("github.com/acme/shop")
    expect(existsSync(folderOf())).toBe(false)
  })
})
