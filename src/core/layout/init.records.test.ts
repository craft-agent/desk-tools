import { afterEach, describe, expect, test } from "bun:test"
import { chmod, lstat, mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { makeFolders, planFolders, proposeLayout } from "./init"
import { removeTemporaryFolders, temporaryFolder } from "./load.testing"

afterEach(removeTemporaryFolders)

const withRecords = (root: string) => ({
  ...proposeLayout({ root, areas: [], inbox: "private" }),
  records: { folder: "cards" },
})

const modeOf = async (path: string) => (await lstat(path)).mode & 0o777

describe("the folder of the records at init", () => {
  test("is made for the owner's account alone", async () => {
    const root = await temporaryFolder()
    const plan = await planFolders(withRecords(root))
    expect(plan.make).toContainEqual({ path: join(root, "cards"), restricted: true })
    await makeFolders(plan, () => {})
    expect(await modeOf(join(root, "cards"))).toBe(0o700)
  })

  test("is left with its mode where it is there", async () => {
    const root = await temporaryFolder()
    await mkdir(join(root, "cards"))
    await chmod(join(root, "cards"), 0o755)
    const plan = await planFolders(withRecords(root))
    expect(plan.make.map(({ path }) => path)).not.toContain(join(root, "cards"))
    await makeFolders(plan, () => {})
    expect(await modeOf(join(root, "cards"))).toBe(0o755)
  })

  test("is named where a file lies in its way", async () => {
    const root = await temporaryFolder()
    await writeFile(join(root, "cards"), "")
    expect((await planFolders(withRecords(root))).blocked).toEqual([join(root, "cards")])
  })
})
