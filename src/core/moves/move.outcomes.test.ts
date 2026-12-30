import { afterAll, describe, expect, test } from "bun:test"
import { link, mkdir, readFile, rename, rm, symlink, writeFile } from "node:fs/promises"
import { join, relative, sep } from "node:path"
import type { Disk } from "./disk"
import { discard, relocate } from "./move"
import {
  boxesOf,
  DESTINATION,
  factsOf,
  failureOf,
  ITEM,
  itemAt,
  makeDesk,
  OTHER_PLACE,
  PLACE,
  removeDesks,
  systemError,
  thingsAt,
  trashOf,
  watched,
} from "./moves.testing"

afterAll(removeDesks)

const TEXT = "the item's own text"
const THEIRS = "saved by another program"

/** A desk, with where its item lies and where a relocate takes it. */
async function desk(put: (at: string) => Promise<unknown> = (at) => writeFile(at, TEXT)) {
  const root = await makeDesk()
  const at = join(root, PLACE, ITEM)
  await put(at)
  return { root, at, to: join(root, OTHER_PLACE, DESTINATION) }
}

const folder = async (at: string) => {
  await mkdir(at)
  await writeFile(join(at, "inside"), TEXT)
}

async function relocated(disk: Disk, { root, at, to }: Awaited<ReturnType<typeof desk>>) {
  return relocate(disk, await itemAt(at), to, trashOf(root, PLACE), factsOf(ITEM), trashOf(root, OTHER_PLACE))
}

async function discarded(disk: Disk, { root, at }: { root: string; at: string }) {
  return discard(disk, await itemAt(at), trashOf(root, PLACE), factsOf(ITEM))
}

/** A disk on which another program acts once, before the first operation that `here` picks. */
function once(here: (op: string, path: string) => boolean, act: (path: string) => Promise<unknown>): Disk {
  let done = false
  return watched(async ({ op, path }) => {
    if (done || !here(op, path)) return
    done = true
    await act(path)
  })
}

/** Saves as an editor does: beside, and then by a rename over the name. */
async function savesOver(path: string): Promise<void> {
  await writeFile(`${path}.beside`, THEIRS)
  await rename(`${path}.beside`, path)
}

const textAt = (path: string) => readFile(path, "utf8")
const couldNot = (about: string) => ({ code: "upstream_error", message: `"${PLACE}/${ITEM}" could not be ${about}` })

describe("an item that is deleted right before it leaves its place", () => {
  test("comes back from its further name where the move out of its place then fails", async () => {
    const made = await desk()
    const disk = once(
      (op, path) => op === "rename" && path === made.at,
      async () => {
        await rm(made.at)
        throw systemError("EIO", "failed")
      },
    )
    expect(await failureOf(discarded(disk, made))).toMatchObject(couldNot("moved: EIO."))
    expect(await textAt(made.at)).toBe(TEXT)
    expect(await boxesOf(made.root, PLACE)).toEqual([])
  })

  test("is discarded by way of its further name where that is all there is of it", async () => {
    const made = await desk()
    const disk = once(
      (op, path) => op === "rename" && path === made.at,
      () => rm(made.at),
    )
    const { entry } = await discarded(disk, made)
    expect(await textAt(join(made.root, entry, "item/thing"))).toBe(TEXT)
    expect(await thingsAt(made.at)).toEqual([])
    expect(await boxesOf(made.root, PLACE)).toEqual([join(made.root, entry)])
  })

  // No name that the call knows holds the file, and the number of its names proves nothing, so the further one stays.
  test("is stale where the file has another name elsewhere, and tells of the further name that stays", async () => {
    const made = await desk()
    const elsewhere = join(made.root, "elsewhere/kept")
    await link(made.at, elsewhere)
    const disk = once(
      (op, path) => op === "rename" && path === made.at,
      () => rm(made.at),
    )
    const error = await failureOf(discarded(disk, made))
    expect(error).toMatchObject({ code: "stale" })
    expect(await textAt(elsewhere)).toBe(TEXT)
    const [box] = await boxesOf(made.root, PLACE)
    const second = `${relative(made.root, box!)}/second`
    expect(error.details.lies).toEqual([{ path: `${PLACE}/${ITEM}`, at: second }])
  })
})

describe("a relocate of a file while another program acts", () => {
  test("leaves what is saved at the new name right before it takes that name back", async () => {
    const made = await desk()
    const disk = watched(async ({ op, path }) => {
      if (op === "rename" && path === made.at) throw systemError("EIO", "failed")
      if (op === "rename" && path === made.to) await savesOver(made.to)
    })
    const error = await failureOf(relocated(disk, made))
    expect(error).toMatchObject(couldNot("moved: EIO."))
    expect(error.details?.lies).toBeUndefined()
    expect(await textAt(made.to)).toBe(THEIRS)
    expect(await textAt(made.at)).toBe(TEXT)
    expect(await boxesOf(made.root, PLACE)).toEqual([])
  })

  test("succeeds where the very name that it is about to make appears right before", async () => {
    const made = await desk()
    const disk = once(
      (op, path) => op === "link" && path === made.at,
      () => link(made.at, made.to),
    )
    expect(await relocated(disk, made)).toEqual({})
    expect(await thingsAt(made.at)).toEqual([])
    expect((await thingsAt(made.to))[0]).toMatchObject({ content: TEXT, links: 1 })
    expect(await boxesOf(made.root, PLACE)).toEqual([])
  })

  // Linux makes the new name one of the link, macOS one of what the link leads to. No name that the call knows holds
  // that file then, so its further name stays in the trash there, and is told.
  test("is stale where the old name becomes a link to another file right before the new one is made", async () => {
    const made = await desk()
    const other = join(made.root, "elsewhere/other")
    await writeFile(other, THEIRS)
    const disk = once(
      (op, path) => op === "link" && path === made.at,
      async () => {
        await rm(made.at)
        await symlink(other, made.at)
      },
    )
    const error = await failureOf(relocated(disk, made))
    expect(error).toMatchObject({ code: "stale" })
    expect(await thingsAt(made.to)).toEqual([])
    expect((await thingsAt(made.at))[0]).toMatchObject({ kind: "link", target: other })
    const stays = process.platform === "darwin" ? 1 : 0
    expect((await thingsAt(other))[0]).toMatchObject({ content: THEIRS, links: 1 + stays })
    expect(await boxesOf(made.root, PLACE)).toHaveLength(stays)
    expect(error.details?.lies ?? []).toHaveLength(stays)
  })

  test("succeeds where the copy of the old name is taken away from the box right after the rename", async () => {
    const made = await desk()
    const disk = once(
      (op, path) => op === "lstat" && path.includes(`${sep}returned-`),
      (copy) => rm(copy),
    )
    expect(await relocated(disk, made)).toEqual({})
    expect(await textAt(made.to)).toBe(TEXT)
    expect(await thingsAt(made.at)).toEqual([])
    expect(await boxesOf(made.root, PLACE)).toEqual([])
  })
})

describe("a relocate of a folder whose old name something else takes right before the rename", () => {
  /** Moves the item away and puts another thing in its place, right before the folder is renamed. */
  async function swapped(put: (at: string) => Promise<unknown>) {
    const made = await desk(folder)
    const disk = once(
      (op, path) => op === "rename" && path === made.at,
      async () => {
        await rename(made.at, join(made.root, "elsewhere/item"))
        await put(made.at)
      },
    )
    expect(await failureOf(relocated(disk, made))).toMatchObject({ code: "stale" })
    expect(await thingsAt(made.to)).toEqual([])
    expect(await boxesOf(made.root, PLACE)).toEqual([])
    expect(await textAt(join(made.root, "elsewhere/item/inside"))).toBe(TEXT)
    return made
  }

  test("sends another folder back", async () => {
    const made = await swapped(async (at) => {
      await mkdir(at)
      await writeFile(join(at, "inside"), THEIRS)
    })
    expect(await textAt(join(made.at, "inside"))).toBe(THEIRS)
  })

  test("sends a file back", async () => {
    const made = await swapped((at) => writeFile(at, THEIRS))
    expect((await thingsAt(made.at))[0]).toMatchObject({ content: THEIRS, links: 1 })
  })
})
