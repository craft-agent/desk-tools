import { randomBytes } from "node:crypto"
import { join } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { hasSystemCode } from "../grant/store"
import { readAtMost } from "../layout/file"
import { isGone } from "../layout/folders"
import { fromDesk, LOCK_FILE, readyTrash, type TrashPlace } from "./box"
import { READ_FLAGS, type Disk } from "./disk"
import { BusyTrashError, explain, notALockError } from "./failures"
import { lookAt } from "./identity"

const TOKEN_BYTES = 16
const TOKEN_LENGTH = TOKEN_BYTES * 2
const TOKEN_PATTERN = new RegExp(`^[0-9a-f]{${TOKEN_LENGTH}}$`)
/** How long a call waits for the calls before it. */
const WAIT_MS = 10_000
/** A lock older than this was left by a call that died: a move takes a few milliseconds. */
const STALE_MS = 30_000
const RETRY_MIN_MS = 25
const RETRY_JITTER_MS = 25

type Lock = { token: string; old: boolean }

/**
 * What lies under the name of a lock: nothing, a lock, or something of
 * somebody's. A lock is a file that is empty, as one is that is just being
 * made, or holds a token; its token and its age are read from one open file.
 */
async function lockAt(disk: Disk, path: string): Promise<Lock | "foreign" | undefined> {
  const look = await lookAt(disk, path)
  if (look === undefined) return undefined
  if (look.kind !== "file") return "foreign"
  let handle
  try {
    handle = await disk.open(path, READ_FLAGS)
  } catch (error) {
    if (isGone(error)) return undefined
    throw error
  }
  try {
    const { mtimeMs } = await handle.stat()
    const token = (await readAtMost(handle, TOKEN_LENGTH + 1, undefined)).toString()
    if (token !== "" && !TOKEN_PATTERN.test(token)) return "foreign"
    return { token, old: Date.now() - mtimeMs > STALE_MS }
  } finally {
    await handle.close()
  }
}

/** Makes a file that holds the call's token, where nothing lies; false where another one does. */
async function make(disk: Disk, path: string, token: string): Promise<boolean> {
  try {
    await disk.writeNew(path, token)
    return true
  } catch (error) {
    // A network file system can make the file and still answer with an error.
    const there = await lockAt(disk, path).catch(() => undefined)
    if (there !== "foreign" && there?.token === token) return true
    if (hasSystemCode(error, "EEXIST")) return false
    throw error
  }
}

/**
 * Removes the lock that holds the token `of`, for the call whose token is
 * `token`. Who may do that is decided once, by making a file that is named
 * after `of`: its maker looks once more, and a lock is removed in no other way,
 * so that one which was made in the meantime has another token and is never
 * hit. False where another call is about it.
 *
 * Three things can still remove the lock of a call that is at work: a claim that
 * two calls find old at one moment; a call that stalls for as long as makes a
 * lock old, in here or between making a lock and writing its token; and a clock
 * that runs that far ahead of the volume's, as over a network, to which every
 * lock looks old. What holds then is the rule of `removeCopy` in names.ts.
 */
async function remove(disk: Disk, path: string, of: string, token: string): Promise<boolean> {
  const claim = `${path}.${of}`
  if (!(await make(disk, claim, token))) {
    // A claim that is old was left by a call that died in between.
    const left = await lockAt(disk, claim)
    if (left !== "foreign" && left?.old) await disk.unlink(claim).catch(() => {})
    return false
  }
  try {
    const now = await lockAt(disk, path)
    // An empty lock has no token of its own, so only its age tells it from one that is just being made.
    if (now !== "foreign" && now?.token === of && (of !== "" || now.old)) await disk.unlink(path)
    return true
  } finally {
    await disk.unlink(claim).catch(() => {})
  }
}

/** Takes the lock of a trash, waiting until `deadline` for a call that holds it, and gives the path of its file. */
async function take(disk: Disk, trash: TrashPlace, token: string, deadline: number): Promise<string> {
  const path = join(trash.at, LOCK_FILE)
  const shown = (onDisk: string) => fromDesk(trash, onDisk)
  try {
    await readyTrash(disk, trash)
    while (!(await make(disk, path, token))) {
      const lock = await lockAt(disk, path)
      if (lock === "foreign") throw notALockError(shown(path))
      if (Date.now() >= deadline) throw new BusyTrashError(trash.path)
      if (lock === undefined) continue
      if (!lock.old || !(await remove(disk, path, lock.token, token))) {
        await sleep(RETRY_MIN_MS + Math.random() * RETRY_JITTER_MS)
      }
    }
  } catch (error) {
    throw await explain(disk, shown, error, { item: trash.at })
  }
  return path
}

/**
 * Runs `run` while holding the lock of each trash, so that the calls that change
 * a trash take turns. The locks are taken in the order of the trashes' paths,
 * each once, so that two calls never wait for each other. A lock is a file in
 * its trash since every process that moves something out of a place writes
 * there, whatever harness, user directory or container it runs in. One that
 * cannot be given back is taken over in time.
 */
export async function withTrashes<T>(disk: Disk, trashes: TrashPlace[], run: () => Promise<T>): Promise<T> {
  const token = randomBytes(TOKEN_BYTES).toString("hex")
  const deadline = Date.now() + WAIT_MS
  const inOrder = [...new Map(trashes.map((trash) => [trash.path, trash])).values()].sort((a, b) =>
    a.path < b.path ? -1 : 1,
  )
  const held: string[] = []
  try {
    for (const trash of inOrder) held.push(await take(disk, trash, token, deadline))
    return await run()
  } finally {
    for (const path of held.reverse()) await remove(disk, path, token, token).catch(() => {})
  }
}
