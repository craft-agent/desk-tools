import { afterEach, describe, expect, test } from "bun:test"
import { symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { readJsonFile } from "./json-file"
import { removeTemporaryFolders, temporaryFolder } from "./layout/load.testing"

const RULES = { maxBytes: 1024, followLink: false }

const NOT_FOLLOWED = { state: "unreadable", detail: "It is a link, which is not followed." } as const

afterEach(removeTemporaryFolders)

async function withTarget() {
  const folder = await temporaryFolder()
  await writeFile(join(folder, "target.json"), "{}")
  return folder
}

describe("readJsonFile", () => {
  test.each(["target.json", "nowhere", "."])("does not follow a link to %s where told not to", async (target) => {
    const folder = await withTarget()
    await symlink(join(folder, target), join(folder, "link.json"))
    expect(await readJsonFile(join(folder, "link.json"), RULES)).toEqual(NOT_FOLLOWED)
  })

  test("follows a link where told to", async () => {
    const folder = await withTarget()
    await symlink(join(folder, "target.json"), join(folder, "link.json"))
    const reading = await readJsonFile(join(folder, "link.json"), { ...RULES, followLink: true })
    expect(reading).toEqual({ state: "parsed", text: "{}", value: {} })
  })

  test("reads a file and says that none is there, without following a link", async () => {
    const folder = await withTarget()
    expect((await readJsonFile(join(folder, "target.json"), RULES)).state).toBe("parsed")
    expect(await readJsonFile(join(folder, "none.json"), RULES)).toEqual({ state: "missing" })
  })
})
