import { afterAll, afterEach, describe, expect, setSystemTime, test } from "bun:test"
import { readFile, unlink, utimes, writeFile } from "node:fs/promises"
import { basename } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { LOCK_FILE } from "./box"
import { realDisk } from "./disk"
import { withTrashes } from "./lock"
import { counted, desk, locked, lockNames, OLD_S, OTHERS, passTheWait, standing, waitingOut } from "./lock.testing"
import { failureOf, removeDesks, signal, thingsAt, watched } from "./moves.testing"

afterAll(removeDesks)
afterEach(() => void setSystemTime())

describe("a lock that is old", () => {
  test.each(["", OTHERS])("is taken over from a dead call after its time, also where it holds %j", async (text) => {
    const { trash, file } = await desk()
    await locked(file, OLD_S, text)
    expect(await withTrashes(realDisk, [trash], async () => "ran")).toBe("ran")
    expect(await lockNames(trash)).toEqual([])
  })

  test("that a killed call has just left is waited out and taken over, and the call runs", async () => {
    const { trash, file } = await desk()
    await locked(file, 0)
    let asked = 0
    // The call finds the lock fresh the first time it asks, and old when it asks again.
    const disk = watched(({ op, path }) => {
      if (op === "writeNew" && path === file && (asked += 1) === 2) {
        setSystemTime(new Date(Date.now() + OLD_S * 1000))
      }
    })
    expect(await withTrashes(disk, [trash], async () => "ran")).toBe("ran")
    expect(await lockNames(trash)).toEqual([])
  })

  test.each(["", OTHERS])("is not taken over before its time, also where it holds %j", async (text) => {
    const { trash, file } = await desk()
    await locked(file, 15, text)
    let ran = false
    const run = withTrashes(waitingOut(setSystemTime), [trash], async () => void (ran = true))
    expect(await failureOf(run)).toMatchObject({ trash: trash.path })
    expect(ran).toBe(false)
    expect(await readFile(file, "utf8")).toBe(text)
  })

  test.each([
    { point: "looked at the age of an old lock", op: "writeNew", text: OTHERS },
    { point: "looked at the age of an old, empty lock", op: "writeNew", text: "" },
    { point: "removed an old lock", op: "unlink", text: OTHERS },
  ])("lets one of three calls in at a time, where one stands after it has $point", async ({ op, text }) => {
    const { trash, file } = await desk()
    await locked(file, OLD_S, text)
    const claim = `${LOCK_FILE}.${text}`
    const stopped = standing((coming, name) => coming === op && name === claim)
    const { state, call } = counted(trash)
    const slow = call(stopped.disk)
    await stopped.stands
    const second = call()
    // Where the slow call has removed the lock already, the second can come in while the slow one still stands.
    await Promise.race([state.entered, sleep(100)])
    const third = call()
    stopped.goOn()
    await state.entered
    await sleep(150)
    state.leave()
    await Promise.all([slow, second, third])
    expect({ most: state.most, runs: state.runs }).toEqual({ most: 1, runs: 3 })
    expect(await lockNames(trash)).toEqual([])
  })

  test("that is empty and has come since an old one was looked at is another call's, and stays", async () => {
    const { trash, file } = await desk()
    await locked(file, OLD_S, "")
    const stopped = standing((op, name) => op === "writeNew" && name === `${LOCK_FILE}.`)
    let ran = false
    const slow = withTrashes(stopped.disk, [trash], async () => void (ran = true))
    await stopped.stands
    await unlink(file)
    await writeFile(file, "")
    stopped.goOn()
    await sleep(100)
    expect({ ran, there: (await thingsAt(file)).length }).toEqual({ ran: false, there: 1 })
    await unlink(file)
    await slow
    expect(ran).toBe(true)
  })

  test("is left to the call that took it over, when the one that lost it gives it back", async () => {
    const { trash, file } = await desk()
    const [inside, leave] = [signal(), signal()]
    const slept = withTrashes(realDisk, [trash], async () => {
      inside.done()
      await leave.promise
    })
    await inside.promise
    await utimes(file, 0, 0)
    await withTrashes(realDisk, [trash], async () => {
      const token = await readFile(file, "utf8")
      leave.done()
      await slept
      expect(await readFile(file, "utf8")).toBe(token)
    })
    expect(await lockNames(trash)).toEqual([])
  })

  test("is taken over also where a call died while it took it over", async () => {
    const { trash, file } = await desk()
    await locked(file, OLD_S)
    await locked(`${file}.${OTHERS}`, OLD_S)
    expect(await withTrashes(realDisk, [trash], async () => "ran")).toBe("ran")
    expect(await lockNames(trash)).toEqual([])
  })

  test("that has a fresh claim beside it, though old, is touched by no call, which gives up in time", async () => {
    const { trash, file } = await desk()
    await locked(file, OLD_S)
    await locked(`${file}.${OTHERS}`, 0)
    const before = await thingsAt(trash.at)
    let [asked, ran] = [0, false]
    // The time passes only once the call has tried for the claim, so that it comes to look at it.
    const disk = watched(async ({ op, path }) => {
      if (op === "writeNew" && basename(path) === `${LOCK_FILE}.${OTHERS}` && (asked += 1) === 1) {
        await passTheWait(setSystemTime, path)
      }
    })
    const run = withTrashes(disk, [trash], async () => void (ran = true))
    expect(await failureOf(run)).toMatchObject({ trash: trash.path })
    expect({ ran, asked: asked > 0 }).toEqual({ ran: false, asked: true })
    expect(await thingsAt(trash.at)).toEqual(before)
  })

  test("lets no call in while one stands right before it removes an old lock", async () => {
    const { trash, file } = await desk()
    await locked(file, OLD_S)
    const stopped = standing((op, name) => op === "unlink" && name === LOCK_FILE)
    const { state, call } = counted(trash)
    const slow = call(stopped.disk)
    await stopped.stands
    const others = [call(), call()]
    await sleep(150)
    expect(state.runs).toBe(0)
    stopped.goOn()
    await state.entered
    state.leave()
    await Promise.all([slow, ...others])
    expect({ most: state.most, runs: state.runs }).toEqual({ most: 1, runs: 3 })
    expect(await lockNames(trash)).toEqual([])
  })
})
