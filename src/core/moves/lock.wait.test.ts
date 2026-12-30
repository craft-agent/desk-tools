import { afterAll, afterEach, describe, expect, setSystemTime, test } from "bun:test"
import { mkdir } from "node:fs/promises"
import { join } from "node:path"
import { LOCK_FILE, readyTrash } from "./box"
import { realDisk } from "./disk"
import { waitForTrashes, withTrashes } from "./lock"
import { desk, locked, lockNames, OLD_S } from "./lock.testing"
import { failureOf, OTHER_PLACE, removeDesks, thingsAt, trashOf, watched } from "./moves.testing"

afterAll(removeDesks)
afterEach(() => void setSystemTime())

const later = (seconds: number) => setSystemTime(new Date(Date.now() + seconds * 1000))

/** A disk on which `asked` runs each time a call asks for a lock, with how often that is by now. */
function asking(lock: string, asked: (nth: number) => void) {
  let nth = 0
  return watched(({ op, path }) => {
    if (op === "writeNew" && path === lock) asked((nth += 1))
  })
}

describe("a wait for the calls of a trash", () => {
  test("touches and makes nothing where there is no trash, and where there is no lock", async () => {
    const { root, trash } = await desk()
    const bare = trashOf(root, OTHER_PLACE)
    await mkdir(bare.at)
    const before = await thingsAt(root)
    await waitForTrashes(realDisk, [trashOf(root, "elsewhere"), bare])
    expect(await thingsAt(root)).toEqual(before)
    expect(await lockNames(trash)).toEqual([])
  })

  test("leaves what is no lock to the move", async () => {
    const { trash, file } = await desk()
    await locked(file, 0, "somebody's notes")
    await waitForTrashes(realDisk, [trash])
    expect(await lockNames(trash)).toEqual([LOCK_FILE])
  })

  test("takes over an old lock and gives it back", async () => {
    const { trash, file } = await desk()
    await locked(file, OLD_S)
    await waitForTrashes(realDisk, [trash])
    expect(await lockNames(trash)).toEqual([])
  })

  test("ends at once where its signal aborts", async () => {
    const { trash, file } = await desk()
    await locked(file, 0)
    const controller = new AbortController()
    const disk = asking(file, (nth) => {
      if (nth === 2) controller.abort()
      // A wait that goes on finds the lock old then, and gets through.
      if (nth === 3) later(OLD_S)
    })
    const wait = waitForTrashes(disk, [trash], controller.signal)
    expect(await failureOf(wait)).toMatchObject({ name: "AbortError" })
    expect(await lockNames(trash)).toEqual([LOCK_FILE])
  })

  test("is shorter for a further lock while one is held, which is given back", async () => {
    const { root, trash } = await desk()
    const other = trashOf(root, OTHER_PLACE)
    await readyTrash(realDisk, other)
    const lock = join(other.at, LOCK_FILE)
    await locked(lock, 0)
    const disk = asking(lock, (nth) => {
      if (nth === 2) later(21)
      if (nth === 3) later(10)
    })
    let ran = false
    const run = withTrashes(disk, [trash, other], async () => void (ran = true))
    expect(await failureOf(run)).toMatchObject({ trash: other.path })
    expect({ ran, held: await lockNames(trash) }).toEqual({ ran: false, held: [] })
  })
})
