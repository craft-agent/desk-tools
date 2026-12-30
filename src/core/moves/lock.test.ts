import { afterAll, afterEach, describe, expect, setSystemTime, test } from "bun:test"
import { spawn } from "node:child_process"
import { chmod, link, mkdir, readFile, symlink, unlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { fileURLToPath } from "node:url"
import { LOCK_FILE, readyTrash } from "./box"
import { realDisk, type Disk } from "./disk"
import { withTrashes } from "./lock"
import { counted, desk, locked, lockNames, OLD_S, OTHERS, PAST_THE_WAIT_MS, waitingOut } from "./lock.testing"
import { discard, relocate, replace, restoreOver } from "./move"
import {
  bothTrashes,
  boxesOf,
  DESTINATION,
  entryOf,
  factsOf,
  failureOf,
  ITEM,
  itemAt,
  makeDesk,
  OTHER_PLACE,
  PLACE,
  removeDesks,
  REPLACE_FACTS,
  systemError,
  thingsAt,
  trashOf,
  watched,
} from "./moves.testing"

afterAll(removeDesks)
afterEach(() => void setSystemTime())

const CHILD = fileURLToPath(new URL("./turns.child.testing.ts", import.meta.url))
/** How often each of the two processes raises the number. */
const TURNS = 100

describe("the lock of a trash", () => {
  test("lets two processes take turns, so that neither loses what the other has written", async () => {
    const { root, trash } = await desk()
    const count = join(root, "count")
    await writeFile(count, "0")
    const run = () => {
      const child = spawn(process.execPath, [CHILD, trash.at, count, String(TURNS)], { stdio: "inherit" })
      return new Promise((done) => child.on("close", done))
    }
    expect(await Promise.all([run(), run()])).toEqual([0, 0])
    expect(await readFile(count, "utf8")).toBe(String(2 * TURNS))
  })

  const FOREIGN = {
    "a file of somebody's": (file: string) => locked(file, 0, "somebody's notes"),
    "an old file of somebody's": (file: string) => locked(file, OLD_S, "somebody's notes"),
    "a folder": (file: string) => mkdir(file),
    "a link": (file: string) => symlink("../drafts/thing", file),
  }

  test.each(Object.entries(FOREIGN))("is not made where %s has its name, which stays", async (_, put) => {
    const { at, trash, file } = await desk()
    await put(file)
    const before = await thingsAt(file)
    const run = discard(realDisk, await itemAt(at), trash, factsOf(ITEM))
    expect(await failureOf(run)).toMatchObject({
      code: "forbidden",
      message: `"${trash.path}/${LOCK_FILE}" is no lock of these tools. Move it away, then try again.`,
      details: { reason: "out_of_reach" },
    })
    expect(await thingsAt(file)).toEqual(before)
    expect((await thingsAt(at))[0]).toMatchObject({ content: "the item's own text" })
  })

  test.each(["lstat", "open"])("that goes right before a waiting call's %s of it is no obstacle", async (step) => {
    const { trash, file } = await desk()
    await locked(file, 0)
    let came = 0
    const disk = watched(async ({ op, path }) => {
      // The first time the call asks whether the lock is its own, the second what to make of it.
      if (op === step && path === file && (came += 1) === 2) await unlink(file)
    })
    expect(await withTrashes(disk, [trash], async () => "ran")).toBe("ran")
    expect({ came: came >= 2, left: await lockNames(trash) }).toEqual({ came: true, left: [] })
  })

  test("that is made although the disk answers with an error is the call's, which gives it back", async () => {
    const { trash, file } = await desk()
    const disk = watched(
      () => {},
      ({ op, path }) => {
        if (op === "writeNew" && path === file) throw systemError("EIO", "answered all the same")
      },
    )
    expect(await withTrashes(disk, [trash], async () => "ran")).toBe("ran")
    expect(await lockNames(trash)).toEqual([])
  })

  test("goes to one at a time of two calls that wait for it", async () => {
    const { trash, file } = await desk()
    await locked(file, OLD_S)
    const { state, call } = counted(trash)
    const calls = [call(), call()]
    await state.entered
    await sleep(60)
    state.leave()
    await Promise.all(calls)
    expect({ most: state.most, runs: state.runs }).toEqual({ most: 1, runs: 2 })
    expect(await lockNames(trash)).toEqual([])
  })

  test("is not removed where it is another call's by then, and may be gone", async () => {
    const { trash, file } = await desk()
    await withTrashes(realDisk, [trash], () => writeFile(file, OTHERS))
    expect(await readFile(file, "utf8")).toBe(OTHERS)
    await unlink(file)
    await withTrashes(realDisk, [trash], () => unlink(file))
    expect(await lockNames(trash)).toEqual([])
  })

  test("that a move waits for in vain leaves everything as it was", async () => {
    const { root, at, trash, file } = await desk()
    await locked(file, 0)
    const run = discard(waitingOut(setSystemTime), await itemAt(at), trash, factsOf(ITEM))
    expect(await failureOf(run)).toMatchObject({
      code: "upstream_error",
      message: `"${PLACE}/${ITEM}" could not be moved: another call is at work in "${trash.path}". Try again.`,
    })
    expect((await thingsAt(at))[0]).toMatchObject({ content: "the item's own text" })
    expect(await boxesOf(root, PLACE)).toEqual([])
  })

  test("cannot be made in a trash that may not be written", async () => {
    const { at, trash } = await desk()
    await chmod(trash.at, 0o500)
    try {
      const run = discard(realDisk, await itemAt(at), trash, factsOf(ITEM))
      expect(await failureOf(run)).toMatchObject({ code: "forbidden", details: { reason: "not_writable" } })
    } finally {
      await chmod(trash.at, 0o700)
    }
  })

  /** Moves from the first place to the second, each as an interrupted call or a first one finds the desk. */
  const TO_ANOTHER_PLACE = {
    "a relocate": async (root: string, at: string, to: string) => {
      const item = await itemAt(at)
      return (disk: Disk) => relocate(disk, item, to, trashOf(root, PLACE), factsOf(ITEM), trashOf(root, OTHER_PLACE))
    },
    "a replace that finishes another": async (root: string, at: string, to: string) => {
      await link(at, to)
      const [item, over] = [await itemAt(at), await itemAt(to)]
      return (disk: Disk) => replace(disk, item, over, ...bothTrashes(root), REPLACE_FACTS)
    },
    "a restore over that finishes another": async (root: string, at: string, to: string) => {
      await discard(realDisk, await itemAt(at), trashOf(root, PLACE), factsOf(ITEM))
      const found = await entryOf(root, PLACE)
      const entry = { box: found.box, item: await itemAt(found.at) }
      await link(found.at, to)
      const over = await itemAt(to)
      return (disk: Disk) => restoreOver(disk, entry, over, trashOf(root, OTHER_PLACE), factsOf(DESTINATION))
    },
  }

  test.each(Object.entries(TO_ANOTHER_PLACE))("of the other place is held by %s too", async (_, prepare) => {
    const { root, at } = await desk()
    const other = trashOf(root, OTHER_PLACE)
    const run = await prepare(root, at, join(root, OTHER_PLACE, DESTINATION))
    await readyTrash(realDisk, other)
    await locked(join(other.at, LOCK_FILE), 0)
    const before = await thingsAt(root)
    let asked = 0
    const disk = watched(({ op, path }) => {
      if (op === "writeNew" && path === join(other.at, LOCK_FILE) && (asked += 1) === 1) {
        setSystemTime(new Date(Date.now() + PAST_THE_WAIT_MS))
      }
    })
    expect((await failureOf(run(disk))).message).toContain(`another call is at work in "${other.path}"`)
    expect((await thingsAt(root)).filter(({ path }) => !path.includes(LOCK_FILE))).toEqual(
      before.filter(({ path }) => !path.includes(LOCK_FILE)),
    )
  })

  test("of two trashes does not make two replacements in opposite directions wait for each other", async () => {
    const root = await makeDesk()
    const call = async (from: string, to: string) => {
      const [at, over] = [join(root, from, "drafts-or-docs"), join(root, to, "over")]
      await writeFile(at, `from ${from}`)
      await writeFile(over, "replaced")
      const facts = { item: factsOf("item"), over: factsOf("over") }
      const trashes = [trashOf(root, from), trashOf(root, to)] as const
      const [item, taken] = [await itemAt(at), await itemAt(over)]
      return () => replace(realDisk, item, taken, ...trashes, facts)
    }
    const calls = [await call(PLACE, OTHER_PLACE), await call(OTHER_PLACE, PLACE)]
    const results = await Promise.all(calls.map((run) => run()))
    expect(results.map(({ replaced }) => typeof replaced)).toEqual(["string", "string"])
  })
})
