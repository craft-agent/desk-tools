import { afterEach, describe, expect, mock, setSystemTime, spyOn, test } from "bun:test"
import { mkdir, rm, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { performance } from "node:perf_hooks"
import { DOCS, keep } from "../filing/promote.testing"
import { removeTemporaryFolders } from "../layout/load.testing"
import { LOCK_FILE } from "../moves/box"
import { realDisk } from "../moves/disk"
import { locked, passTheWait } from "../moves/lock.testing"
import { bring, letGo } from "../trash/restore.testing"
import { add, DRAFTS, namesIn, put, writesDesk } from "./writes.testing"

const now = performance.now.bind(performance)
let ahead = 0

afterEach(async () => {
  mock.restore()
  setSystemTime()
  ahead = 0
  await removeTemporaryFolders()
})

/** Lets time pass for the age of a lock and for the time of a walk alike, without waiting for it. */
function pass(seconds: number): void {
  ahead += seconds * 1000
  spyOn(performance, "now").mockImplementation(() => now() + ahead)
  setSystemTime(new Date(Date.now() + seconds * 1000))
}

/**
 * Leaves a lock in the trash of a place, as a call that was just killed does,
 * and runs `asked` each time a call asks for it, with how often that is by now.
 */
async function lockedTrash(root: string, place: string, asked: (nth: number, lock: string) => unknown) {
  const trash = join(root, place, ".trash")
  const lock = join(trash, LOCK_FILE)
  await mkdir(trash, { recursive: true })
  await locked(lock, 0)
  const { writeNew } = realDisk
  let nth = 0
  spyOn(realDisk, "writeNew").mockImplementation(async (path, text) => {
    if (path === lock) await asked((nth += 1), lock)
    return writeNew(path, text)
  })
}

/** A call waits, `meanwhile` happens, and the lock that it waits for grows old. */
const duringTheWait = (root: string, meanwhile: () => unknown) =>
  lockedTrash(root, "Projects/Acme", async (nth) => {
    if (nth !== 2) return
    await meanwhile()
    pass(31)
  })

describe("a lock that a killed call left in the trash of the project", () => {
  test("is waited out once, and every item moves, however long the wait was", async () => {
    const { root, file } = await writesDesk()
    const names = ["1", "2", "3", "4", "5"]
    for (const name of names) await put(root, `drafts/job/${name}`)
    await duringTheWait(root, () => {})
    const items = names.map((name) => ({ from: `drafts/job/${name}`, to: `${DOCS}/${name}` }))
    const result = await keep(file, items)
    expect([result.errors, result.totals.items]).toEqual([undefined, 5])
  })
})

describe("what changes while a call waits for a lock", () => {
  test("in the folder that is about to move stops it", async () => {
    const { root, file } = await writesDesk()
    await put(root, "drafts/job/kit/a.txt")
    await duringTheWait(root, () => put(root, "drafts/job/kit/AGENTS.md"))
    const call = keep(file, [{ from: "drafts/job/kit", to: `${DOCS}/kit` }])
    await expect(call).rejects.toMatchObject({ code: "stale" })
    expect(await namesIn(root, "drafts/job/kit")).toEqual(["AGENTS.md", "a.txt"])
  })

  test("on the way to the destination stops it", async () => {
    const { root, file } = await writesDesk()
    await put(root, "drafts/job/a.txt")
    await mkdir(join(root, `${DOCS}/sub`), { recursive: true })
    await duringTheWait(root, async () => {
      await rm(join(root, `${DOCS}/sub`), { recursive: true })
      await mkdir(join(root, "shelf"))
      await symlink(join(root, "shelf"), join(root, `${DOCS}/sub`))
    })
    const call = keep(file, [{ from: "drafts/job/a.txt", to: `${DOCS}/sub/a.txt` }])
    await expect(call).rejects.toMatchObject({ code: "forbidden", details: { reason: "out_of_reach" } })
    expect(await namesIn(root, "shelf")).toEqual([])
    expect(await namesIn(root, "drafts/job")).toEqual(["a.txt"])
  })

  test("stops a discard", async () => {
    const { root, file } = await writesDesk()
    await put(root, `${DRAFTS}/kit/a.txt`)
    await duringTheWait(root, () => writeFile(join(root, `${DRAFTS}/kit/b.txt`), "b"))
    await expect(add(file, [`${DRAFTS}/kit`])).rejects.toMatchObject({ code: "stale" })
    expect(await namesIn(root, `${DRAFTS}/kit`)).toEqual(["a.txt", "b.txt"])
  })

  test("stops a restore", async () => {
    const { root, file } = await writesDesk()
    await put(root, `${DRAFTS}/kit/a.txt`)
    const [item] = await letGo(file, [`${DRAFTS}/kit`])
    await duringTheWait(root, () => put(root, `${item!.entry}/item/kit/b.txt`))
    await expect(bring(file, [item!])).rejects.toMatchObject({ code: "stale" })
    expect(await namesIn(root, DRAFTS)).toEqual([])
  })

  test("is the call itself, which is cancelled and moves nothing", async () => {
    const { root, file } = await writesDesk()
    await put(root, "drafts/job/a.txt")
    const controller = new AbortController()
    await lockedTrash(root, "Projects/Acme", (nth) => {
      if (nth === 2) controller.abort()
      if (nth === 3) pass(31)
    })
    const item = { from: "drafts/job/a.txt", to: `${DOCS}/a.txt` }
    const call = keep(file, [item], {}, { signal: controller.signal })
    await expect(call).rejects.toMatchObject({ name: "AbortError" })
    expect(await namesIn(root, "drafts/job")).toEqual(["a.txt"])
  })
})

describe("a wait that ends in vain", () => {
  test("leaves the items after it untried, and says of each to try again", async () => {
    const { root, file } = await writesDesk()
    const paths = [`${DRAFTS}/a`, "Projects/Ledger/drafts/b", `${DRAFTS}/c`, `${DRAFTS}/d`]
    for (const path of paths) await put(root, path)
    await lockedTrash(root, "Projects/Ledger", async (nth, lock) => {
      if (nth === 2) await passTheWait(setSystemTime, lock)
    })
    const result = await add(file, paths)
    const busy = 'another call is at work in "Projects/Ledger/.trash". Try again.'
    expect(result.discarded.map(({ path }: any) => path)).toEqual([paths[0]])
    expect(result.errors).toEqual({
      [paths[1]!]: `upstream_error: "${paths[1]}" could not be moved: ${busy}`,
      [paths[2]!]: `upstream_error: "${paths[2]}" was not tried, since ${busy}`,
      [paths[3]!]: `upstream_error: "${paths[3]}" was not tried, since ${busy}`,
    })
    expect(await namesIn(root, DRAFTS)).toEqual(["c", "d"])
  })
})
