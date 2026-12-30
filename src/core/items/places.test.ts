import { afterEach, describe, expect, test } from "bun:test"
import { readdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { foldsCase, removeTemporaryFolders, temporaryFolder } from "../layout/load.testing"
import { heldName } from "./places"

const FOLDS_CASE = await foldsCase(await temporaryFolder())

/** Nobody sees it, and `nameKey` passes over it. */
const JOINER = "\u200D"

afterEach(removeTemporaryFolders)

async function folderOf(...names: string[]): Promise<string> {
  const folder = await temporaryFolder()
  for (const name of names) await writeFile(join(folder, name), name)
  return folder
}

describe("heldName", () => {
  test("gives back a name that is there as it is spelled, and one that nothing has", async () => {
    const folder = await folderOf("Scan.pdf")
    expect(await heldName(folder, "Scan.pdf")).toBe("Scan.pdf")
    expect(await heldName(folder, "gone.pdf")).toBe("gone.pdf")
    expect(await heldName(join(folder, "nowhere"), "scan.pdf")).toBe("scan.pdf")
  })

  test.skipIf(!FOLDS_CASE)("gives the spelling of the disk where the volume finds another one", async () => {
    expect(await heldName(await folderOf("Scan.pdf"), "SCAN.PDF")).toBe("Scan.pdf")
  })

  test.skipIf(!FOLDS_CASE)("gives the entry that the volume finds, not one whose name only looks like it", async () => {
    // A folder lists its entries in an order of its own, so that one pair could pass by chance.
    const numbers = Array.from({ length: 20 }, (_, at) => at)
    const names = numbers.flatMap((at) => [`a${JOINER}b${at}`, `ab${at}`])
    const folder = await folderOf(...names)
    // Some volumes take the two for one name.
    if ((await readdir(folder)).length < names.length) return
    for (const name of names) expect(await heldName(folder, name.toUpperCase())).toBe(name)
  })
})
