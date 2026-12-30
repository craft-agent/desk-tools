import { afterAll, describe, expect, test } from "bun:test"
import { existsSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { link, readdir, readFile, readlink, rename, rmdir, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, sep } from "node:path"
import { newBox, readyTrash } from "./box"
import { realDisk } from "./disk"
import { discard, relocate, restore } from "./move"
import {
  boxesOf,
  complaintsOf,
  DESTINATION,
  discardAt,
  entryOf,
  errorOf,
  factsOf,
  ITEM,
  itemAt,
  makeDesk,
  OTHER_PLACE,
  PLACE,
  removeDesk,
  removeDesks,
  systemError,
  TABLE_TIMEOUT_MS,
  trashOf,
  watched,
} from "./moves.testing"
import { CASES, stepsOf } from "./trials.testing"

afterAll(removeDesks)

/** A desk whose file has been discarded and has a further name in its box, as an interrupted call leaves it. */
async function boxed() {
  const root = await makeDesk()
  const at = join(root, PLACE, ITEM)
  await writeFile(at, "the item's own text")
  await discardAt(root, at)
  const { box, at: inBox } = await entryOf(root, PLACE)
  await link(inBox, join(box.at, "second"))
  return { at, box, item: await itemAt(inBox) }
}

describe("what a stranger puts into a box", () => {
  test("stays where it is saved over the further name as a restore gives that up", async () => {
    const { at, box, item } = await boxed()
    const second = join(box.at, "second")
    const disk = watched(async ({ op, path }) => {
      if (op !== "rename" || path !== second) return
      await writeFile(`${second}.beside`, "saved by another program")
      await rename(`${second}.beside`, second)
    })
    expect(await restore(disk, { box, item }, at)).toEqual({})
    expect(await readFile(second, "utf8")).toBe("saved by another program")
    expect(await readFile(at, "utf8")).toBe("the item's own text")
  })

  test("stays where it lies at the name of a folder that a restore is about to make", async () => {
    const { at, box, item } = await boxed()
    let taken: string | undefined
    const disk = watched(({ op, path }) => {
      if (op !== "mkdir" || taken || !path.includes(`${sep}returned-`)) return
      taken = path
      writeFileSync(path, "made by another program")
    })
    expect(await restore(disk, { box, item }, at)).toEqual({})
    expect(await readFile(taken!, "utf8")).toBe("made by another program")
    expect(await readFile(at, "utf8")).toBe("the item's own text")
  })
})

describe("a newer file that is saved under the old name right as its item is discarded", () => {
  /** Discards a file that another program saves over right before it is renamed; `then` acts before each later step. */
  async function savedOver(then: (op: string, at: string) => void = () => {}) {
    const root = await makeDesk()
    const at = join(root, PLACE, ITEM)
    await writeFile(at, "the item's own text")
    let saved = false
    const disk = watched(async ({ op, path }) => {
      if (saved) return then(op, at)
      if (op !== "rename" || path !== at) return
      saved = true
      await writeFile(`${at}.beside`, "the newer text")
      await rename(`${at}.beside`, at)
    })
    const result = await discard(disk, await itemAt(at), trashOf(root, PLACE), factsOf(ITEM))
    const textAt = (path: string) => readFile(join(root, path), "utf8")
    expect(await textAt(`${result.entry}/item/thing`)).toBe("the item's own text")
    return { newer: result.newer!, textAt }
  }

  test("goes back to its name", async () => {
    const { newer, textAt } = await savedOver()
    expect(newer).toBe(`${PLACE}/${ITEM}`)
    expect(await textAt(newer)).toBe("the newer text")
  })

  test("gets an entry of its own in the trash where the name is taken once more", async () => {
    const { newer, textAt } = await savedOver((op, at) => {
      if (op === "link" && !existsSync(at)) writeFileSync(at, "a third text")
    })
    expect(await textAt(`${PLACE}/${ITEM}`)).toBe("a third text")
    expect(newer).toMatch(/^Projects\/Acme\/\.trash\/[^/]+\/returned-[a-z0-9]{6}\/thing$/)
    expect(await textAt(newer)).toBe("the newer text")
    expect(JSON.parse(await textAt(`${newer}/../../record.json`))).toMatchObject({ from: ITEM, reason: "given_up" })
  })
})

describe("what a failed discard says it left in the trash", () => {
  /** A desk whose file cannot leave its place, so that only its further name is left to remove. */
  async function stuck(then: (op: string, path: string) => Promise<void> | void) {
    const root = await makeDesk()
    const at = join(root, PLACE, ITEM)
    await writeFile(at, "the item's own text")
    let failed = false
    const disk = watched(async ({ op, path }) => {
      if (op === "rename" && path === at) {
        failed = true
        throw systemError("EIO", "failed")
      }
      if (failed) await then(op, path)
    })
    return errorOf(discard(disk, await itemAt(at), trashOf(root, PLACE), factsOf(ITEM)))
  }
  const isSecond = (path: string) => path.endsWith(`${sep}second`)

  test("is told in the message alone where it cannot be looked at", async () => {
    const error = await stuck((op, path) => {
      if (op === "lstat" && isSecond(path)) throw systemError("EACCES", "no")
    })
    expect(error.message).toMatch(
      /Whether a file of "Projects\/Acme\/drafts\/thing" lies at ".*\/second" cannot be told: EACCES\./,
    )
    expect(error.details?.lies).toBeUndefined()
  })

  test("is not told where another file lies there by now", async () => {
    const error = await stuck(async (op, path) => {
      if (op !== "unlink" || !isSecond(path)) return
      await writeFile(`${path}.beside`, "saved by another program")
      await rename(`${path}.beside`, path)
      throw systemError("EIO", "failed")
    })
    expect(error.message).toContain("A step back failed at")
    expect(error.message).not.toContain("lies at")
    expect(error.details?.lies).toBeUndefined()
  })
})

describe("a folder of the box that goes away", () => {
  test("is no reason to take the old name for given up", async () => {
    const root = await makeDesk()
    const at = join(root, PLACE, ITEM)
    const to = join(root, OTHER_PLACE, DESTINATION)
    await writeFile(at, "the item's own text")
    const disk = watched(async ({ op, path }) => {
      if (op !== "rename" || path !== at) return
      const box = (await boxesOf(root, PLACE))[0]!
      await rmdir(
        join(
          box,
          (await readdir(box)).find((name) => name.startsWith("returned-"))!,
        ),
      )
    })
    const run = relocate(disk, await itemAt(at), to, trashOf(root, PLACE), factsOf(ITEM), trashOf(root, OTHER_PLACE))
    await expect(run).rejects.toMatchObject({ code: "stale" })
    expect(await readFile(at, "utf8")).toBe("the item's own text")
    await expect(readFile(to, "utf8")).rejects.toMatchObject({ code: "ENOENT" })
  })
})

describe("a record that somebody else made in a new box", () => {
  test("is left there when the box cannot be made", async () => {
    const root = await makeDesk()
    const trash = trashOf(root, PLACE)
    await readyTrash(realDisk, trash)
    const disk = watched(({ op, path }) => {
      if (op === "writeNew") writeFileSync(path, "theirs")
    })
    const record = { ...factsOf(ITEM), kind: "file", reason: "discarded" } as const
    await expect(newBox(disk, trash, record)).rejects.toMatchObject({ code: "EEXIST" })
    const [box] = await boxesOf(root, PLACE)
    expect(await readFile(join(box!, "record.json"), "utf8")).toBe("theirs")
  })
})

/** Whether the volume of the temporary folder takes a link that says bytes which are no UTF-8. */
function takesAnyBytes(): boolean {
  const folder = mkdtempSync(join(tmpdir(), "bytes-"))
  try {
    symlinkSync(Buffer.from([0x61, 0xff]), join(folder, "link"))
    return true
  } catch {
    return false
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

describe("a link that says bytes which are no UTF-8", () => {
  test.skipIf(!takesAnyBytes())("says the same ones after a discard, a restore and a relocate", async () => {
    const root = await makeDesk()
    const at = join(root, PLACE, ITEM)
    const to = join(root, OTHER_PLACE, DESTINATION)
    const bytes = Buffer.from([0x61, 0xff, 0xfe, 0x2f, 0x62])
    await symlink(bytes, at)
    const { entry } = await discard(realDisk, await itemAt(at), trashOf(root, PLACE), factsOf(ITEM))
    const inBox = join(root, entry, "item/thing")
    expect(await readlink(inBox, { encoding: "buffer" })).toEqual(bytes)
    const box = { trash: trashOf(root, PLACE), at: join(root, entry) }
    await restore(realDisk, { box, item: await itemAt(inBox) }, at)
    await relocate(realDisk, await itemAt(at), to, trashOf(root, PLACE), factsOf(ITEM), trashOf(root, OTHER_PLACE))
    expect(await readlink(to, { encoding: "buffer" })).toEqual(bytes)
  })
})

describe("an error of a move of a link", () => {
  const links = CASES.filter(({ kind }) => kind.includes("link"))

  test(
    "says neither what the link says nor a path of the disk, whatever step fails",
    async () => {
      let rows = 0
      const complaints = await complaintsOf(links, async (row) => {
        const wrong: string[] = []
        const { steps } = await stepsOf(row)
        for (let nth = 1; nth <= steps; nth += 1) {
          const trial = await row.prepare()
          const { target } = trial.item[0]!
          const disk = watched((coming) => {
            if (coming.nth !== nth) return
            throw systemError("EIO", `symlink '${target}' -> '${trial.root}'`)
          })
          const error = await errorOf(trial.run(disk))
          const said = error && `${error.message} ${JSON.stringify(error.details ?? {})}`
          rows += error ? 1 : 0
          if (said && (said.includes(target!) || said.includes(trial.root))) {
            wrong.push(`${row.move} of ${row.kind}, step ${nth}: ${said}`)
          }
          await removeDesk(trial)
        }
        return wrong
      })
      expect(complaints).toEqual([])
      expect(rows).toBeGreaterThan(50)
    },
    TABLE_TIMEOUT_MS,
  )
})
