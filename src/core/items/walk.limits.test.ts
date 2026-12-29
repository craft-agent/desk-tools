import { afterEach, describe, expect, test } from "bun:test"
import { utimes, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { performance } from "node:perf_hooks"
import { makeFolders, removeTemporaryFolders, temporaryFolder, withMode } from "../layout/load.testing"
import { measure, READ_LIMITS, walkBudget } from "./walk"

afterEach(removeTemporaryFolders)

const unlessRoot = test.skipIf(process.getuid?.() === 0)

async function files(root: string, ...paths: string[]): Promise<void> {
  for (const path of paths) await writeFile(join(root, path), "x")
}

const numbered = (count: number) => Array.from({ length: count }, (_, index) => String(index).padStart(3, "0"))

/** The paths a walk tells of, and what it measured. */
async function walked(path: string, budget = walkBudget(READ_LIMITS), signal?: AbortSignal) {
  const met: string[] = []
  const measured = await measure(path, budget, { signal, onMet: (entry) => met.push(entry.path) })
  return { met, measured: measured! }
}

describe("measure on what cannot be read", () => {
  unlessRoot("names a folder that cannot be listed, and counts the rest", async () => {
    const root = await temporaryFolder()
    await makeFolders(root, "locked", "open")
    await files(root, "locked/hidden", "open/seen")
    await withMode(join(root, "locked"), 0o000, async () => {
      const { met, measured } = await walked(root)
      expect(measured).toMatchObject({ files: 1, ended: false, unread: { total: 1, items: ["locked"] } })
      expect(met).toEqual(["locked", "open/seen", "open"])
      expect((await walked(join(root, "locked"))).measured.unread).toEqual({ total: 1, items: ["."] })
    })
  })

  unlessRoot("names a folder that can be listed and not looked into, once", async () => {
    const root = await temporaryFolder()
    await makeFolders(root, "listed/below")
    await files(root, "listed/a", "listed/b", "c")
    await utimes(join(root, "c"), 1000, 1000)
    await withMode(join(root, "listed"), 0o400, async () => {
      const { met, measured } = await walked(root)
      expect(measured).toMatchObject({ files: 1, newest: 1_000_000, unread: { total: 1, items: ["listed"] } })
      expect(met).toEqual(["c", "listed"])
      expect((await walked(join(root, "listed"))).measured.unread).toEqual({ total: 1, items: ["."] })
    })
  })
})

describe("measure on a name that is no UTF-8", () => {
  test("names its folder, where the volume takes such a name", async () => {
    const root = await temporaryFolder()
    await files(root, "a", "\uFFFD")
    const shiftJis = Buffer.concat([Buffer.from(`${root}/`), Buffer.from([0x82, 0xa0])])
    const taken = await writeFile(shiftJis, "x").then(
      () => true,
      () => false,
    )
    const { met, measured } = await walked(root)
    expect(met).toEqual(["a", "\uFFFD"])
    expect(measured.unread).toEqual(taken ? { total: 1, items: ["."] } : { total: 0, items: [] })
  })
})

describe("measure with a budget", () => {
  test("reads by the limits of the conventions", () => {
    expect(READ_LIMITS).toEqual({ entries: 500_000, ms: 30_000 })
    const before = performance.now()
    const budget = walkBudget({ entries: 3, ms: 1000 })
    expect(budget.entries).toBe(3)
    expect(budget.deadline).toBeGreaterThanOrEqual(before + 1000)
    expect(budget.deadline).toBeLessThanOrEqual(performance.now() + 1000)
  })

  test("stops at the same place each time, and the next walk stops at once", async () => {
    const root = await temporaryFolder()
    await files(root, "d", "b", "e", "a", "c")
    const budget = walkBudget({ entries: 3, ms: 30_000 })
    const first = await walked(root, budget)
    expect(first.met).toEqual(["a", "b"])
    expect(first.measured).toMatchObject({ kind: "folder", files: 2, bytes: 2, ended: true })
    expect(budget.entries).toBe(0)
    const next = await walked(root, budget)
    expect(next.met).toEqual([])
    expect(next.measured).toMatchObject({ kind: "folder", files: 0, bytes: 0, ended: true })
    expect((await walked(join(root, "a"), budget)).measured).toMatchObject({ kind: "file", files: 0, ended: true })
  })

  test("takes one of one budget for every entry of every item, batch after batch", async () => {
    const root = await temporaryFolder()
    await makeFolders(root, "many", "few")
    await files(root, ...numbered(200).map((name) => `many/${name}`), "few/one")
    const budget = walkBudget({ entries: 2 + 101, ms: 30_000 })
    expect((await walked(join(root, "few"), budget)).measured).toMatchObject({ files: 1, ended: false })
    const { met, measured } = await walked(join(root, "many"), budget)
    expect(met).toEqual(numbered(100))
    expect(measured).toMatchObject({ files: 100, ended: true })
  })

  test("is not ended where the budget is just enough", async () => {
    const root = await temporaryFolder()
    await makeFolders(root, "empty")
    await files(root, "a")
    const budget = walkBudget({ entries: 3, ms: 30_000 })
    expect((await walked(root, budget)).measured.ended).toBe(false)
    expect(budget.entries).toBe(0)
  })

  test("looks into no further folder, and still tells of those it met", async () => {
    const root = await temporaryFolder()
    await makeFolders(root, "a", "b")
    await files(root, "a/1", "a/2", "b/3")
    const { met, measured } = await walked(root, walkBudget({ entries: 4, ms: 30_000 }))
    expect(met).toEqual(["a/1", "a", "b"])
    expect(measured).toMatchObject({ files: 1, ended: true })
  })

  test("gives the item's kind alone past a deadline", async () => {
    const root = await temporaryFolder()
    await files(root, "a")
    await utimes(root, 1000, 1000)
    const { met, measured } = await walked(root, walkBudget({ entries: 100, ms: 0 }))
    expect(met).toEqual([])
    expect(measured).toMatchObject({ kind: "folder", files: 0, newest: 1_000_000, ended: true })
  })

  test("stops where it is when the deadline passes on the way", async () => {
    const root = await temporaryFolder()
    await makeFolders(root, "later")
    await files(root, "a", "later/b")
    const budget = { entries: 100, deadline: performance.now() + 200 }
    const met: string[] = []
    const measured = await measure(root, budget, {
      onMet: (entry) => {
        met.push(entry.path)
        while (performance.now() <= budget.deadline);
      },
    })
    expect(met).toEqual(["a", "later"])
    expect(measured).toMatchObject({ files: 1, ended: true })
  })
})

describe("measure with a signal", () => {
  const aborted = { name: "AbortError" }

  test("rejects with the AbortError of an aborted signal, for a file too", async () => {
    const root = await temporaryFolder()
    await files(root, "a")
    for (const path of [root, join(root, "a")]) {
      await expect(walked(path, undefined, AbortSignal.abort())).rejects.toMatchObject(aborted)
    }
  })

  test("stops before the next folder or batch once it aborts", async () => {
    const root = await temporaryFolder()
    await makeFolders(root, "below")
    await files(root, ...numbered(100), "below/a")
    const controller = new AbortController()
    const met: string[] = []
    const call = measure(root, walkBudget(READ_LIMITS), {
      signal: controller.signal,
      onMet: (entry) => {
        met.push(entry.path)
        controller.abort()
      },
    })
    await expect(call).rejects.toMatchObject(aborted)
    expect(met).toEqual(numbered(64))
  })
})
