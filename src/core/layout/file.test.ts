import { afterEach, describe, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { chmod, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { loadLayout } from "./load"
import { layoutFile, placesOf, readyLayout, removeTemporaryFolders, smallest, temporaryFolder } from "./load.testing"

/** The documented limit of the file. */
const LIMIT = 256 * 1024
const FIFO_TIMEOUT_MS = 5000

afterEach(removeTemporaryFolders)

function hasMkfifo(): boolean {
  try {
    execFileSync("sh", ["-c", "command -v mkfifo"])
    return true
  } catch {
    return false
  }
}

/** A valid file padded with spaces to a size in bytes. */
async function ofSize(size: number): Promise<string> {
  const text = JSON.stringify(smallest(await temporaryFolder()))
  return layoutFile(text + " ".repeat(size - Buffer.byteLength(text)))
}

describe("loadLayout on a file that cannot be read", () => {
  test("is missing when nothing is at the path", async () => {
    const folder = await temporaryFolder()
    expect(await loadLayout(join(folder, "layout.json"))).toEqual({ state: "missing" })
    expect(await loadLayout(join(folder, "no", "layout.json"))).toEqual({ state: "missing" })
  })

  test("is unreadable as a link whose target is gone", async () => {
    const link = join(await temporaryFolder(), "layout.json")
    await symlink(join(await temporaryFolder(), "gone.json"), link)
    expect(await loadLayout(link)).toMatchObject({ state: "unreadable", detail: expect.stringContaining("target") })
  })

  test("is unreadable where a part of the path is no folder", async () => {
    const file = await layoutFile("{}")
    expect(await loadLayout(join(file, "layout.json"))).toMatchObject({
      state: "unreadable",
      detail: expect.stringContaining("no folder"),
    })
  })

  test("is unreadable as a folder", async () => {
    expect(await loadLayout(await temporaryFolder())).toEqual({ state: "unreadable", detail: "It is a folder." })
  })

  test("is unreadable as links that lead in a circle", async () => {
    const folder = await temporaryFolder()
    await symlink(join(folder, "b"), join(folder, "a"))
    await symlink(join(folder, "a"), join(folder, "b"))
    expect((await loadLayout(join(folder, "a"))).state).toBe("unreadable")
  })

  test.skipIf(!hasMkfifo())(
    "is unreadable as a FIFO, without waiting for a writer",
    async () => {
      const fifo = join(await temporaryFolder(), "layout.json")
      execFileSync("mkfifo", [fifo])
      expect(await loadLayout(fifo)).toEqual({ state: "unreadable", detail: "It is no regular file." })
    },
    FIFO_TIMEOUT_MS,
  )

  test.skipIf(process.getuid?.() === 0)("is unreadable without permission", async () => {
    const file = await layoutFile("{}")
    await chmod(file, 0o000)
    expect(await loadLayout(file)).toEqual({ state: "unreadable", detail: "There is no permission to read it." })
  })
})

describe("loadLayout on a file that is no layout", () => {
  test("takes a file of the largest size and refuses one byte more", async () => {
    expect((await readyLayout(await ofSize(LIMIT))).areas).toEqual([])
    expect(await placesOf(await ofSize(LIMIT + 1))).toEqual(["too_large"])
    expect(await placesOf(await ofSize(4 * LIMIT))).toEqual(["too_large"])
  })

  test("refuses bytes that are no UTF-8", async () => {
    const file = await layoutFile(Buffer.from([0x7b, 0xff, 0x7d]))
    expect(await placesOf(file)).toEqual(["not_text"])
  })

  test("takes a byte order mark as no part of the text", async () => {
    const file = await layoutFile("")
    await writeFile(file, `\uFEFF${JSON.stringify(smallest(await temporaryFolder()))}`)
    expect((await loadLayout(file)).state).toBe("ready")
  })

  test("refuses text that is no JSON, and an empty file", async () => {
    expect(await placesOf(await layoutFile('{ "version": 1, }'))).toEqual(["not_json"])
    expect(await placesOf(await layoutFile(""))).toEqual(["not_json"])
  })

  test("refuses JSON that is no object", async () => {
    for (const text of ["null", "[]", "1", '"layout"']) {
      expect(await placesOf(await layoutFile(text))).toEqual(["wrong_value"])
    }
  })

  test("throws an AbortError for a cancelled call, whatever the reason", async () => {
    const file = await layoutFile(smallest(await temporaryFolder()))
    await expect(loadLayout(file, AbortSignal.abort("stop"))).rejects.toMatchObject({ name: "AbortError" })
    const controller = new AbortController()
    const reading = loadLayout(join(file, "missing"), controller.signal)
    controller.abort()
    await expect(reading).rejects.toMatchObject({ name: "AbortError" })
  })
})
