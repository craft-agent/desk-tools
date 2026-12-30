import { readdir, utimes, writeFile } from "node:fs/promises"
import { basename, join } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { LOCK_FILE, readyTrash, type TrashPlace } from "./box"
import { realDisk, type Disk } from "./disk"
import { withTrashes } from "./lock"
import { ITEM, makeDesk, PLACE, signal, trashOf, watched } from "./moves.testing"

/** The token of a call that is not one of the test's. */
export const OTHERS = "a".repeat(32)
/** The age, in seconds, of a lock that is old enough to be taken over. */
export const OLD_S = 31
/** Longer than a call waits for a lock. */
export const PAST_THE_WAIT_MS = 11_000

/** A desk with a file, and the lock of its trash. */
export async function desk() {
  const root = await makeDesk()
  const at = join(root, PLACE, ITEM)
  await writeFile(at, "the item's own text")
  const trash = trashOf(root, PLACE)
  await readyTrash(realDisk, trash)
  return { root, at, trash, file: join(trash.at, LOCK_FILE) }
}

/** A lock, or what lies in its place, made this many seconds ago. */
export async function locked(file: string, seconds: number, text = OTHERS): Promise<void> {
  await writeFile(file, text)
  const made = new Date(Date.now() - seconds * 1000)
  await utimes(file, made, made)
}

/** A disk on which more than a call waits passes as soon as it asks for a lock. */
export function waitingOut(setTime: (time: Date) => unknown): Disk {
  let asked = false
  return watched(({ op, path }) => {
    if (asked || op !== "writeNew" || basename(path) !== LOCK_FILE) return
    asked = true
    setTime(new Date(Date.now() + PAST_THE_WAIT_MS))
  })
}

export const lockNames = async ({ at }: TrashPlace) => (await readdir(at)).filter((name) => name.startsWith(LOCK_FILE))

/** Calls of which it is counted how many are inside at once, the first of which stays until it is let go. */
export function counted(trash: TrashPlace) {
  const [entered, leave] = [signal(), signal()]
  const state = { inside: 0, most: 0, runs: 0, entered: entered.promise, leave: leave.done }
  const call = (disk: Disk = realDisk) =>
    withTrashes(disk, [trash], async () => {
      state.most = Math.max(state.most, (state.inside += 1))
      state.runs += 1
      entered.done()
      if (state.runs === 1) await leave.promise
      else await sleep(10)
      state.inside -= 1
    })
  return { state, call }
}

/** A disk that stands before the first operation that `here` picks, until it is let on. */
export function standing(here: (op: string, name: string) => boolean) {
  const [stands, goesOn] = [signal(), signal()]
  let stood = false
  const disk = watched(async ({ op, path }) => {
    if (stood || !here(op, basename(path))) return
    stood = true
    stands.done()
    await goesOn.promise
  })
  return { disk, stands: stands.promise, goOn: goesOn.done }
}
