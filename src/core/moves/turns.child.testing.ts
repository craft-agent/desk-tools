/**
 * A process that takes the lock of a trash over and over, and each time reads a
 * number, raises it and writes it back.
 */
import { readFile, writeFile } from "node:fs/promises"
import { realDisk } from "./disk"
import { withTrashes } from "./lock"

const [at, count, turns] = process.argv.slice(2) as [string, string, string]
const trash = { path: ".trash", at, closed: false }
for (let turn = 0; turn < Number(turns); turn += 1) {
  await withTrashes(realDisk, [trash], async () => {
    await writeFile(count, String(Number(await readFile(count, "utf8")) + 1))
  })
}
