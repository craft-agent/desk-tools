import { afterAll, describe, expect, test } from "bun:test"
import { chmod, link, mkdir, readdir, symlink, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { realDisk } from "./disk"
import { relocate, replace } from "./move"
import {
  allBoxes,
  bothTrashes,
  boxesOf,
  DESTINATION,
  factsOf,
  failureOf,
  faulty,
  isAmong,
  ITEM,
  itemAt,
  makeDesk,
  makeItem,
  OTHER_PLACE,
  PLACE,
  removeDesks,
  REPLACE_FACTS,
  systemError,
  thingsAt,
  trashOf,
  watched,
} from "./moves.testing"
import { CASES, MOVES, type Trial } from "./trials.testing"

afterAll(removeDesks)

/** The item, what it was to replace and the boxes of a trial, which a refused move leaves as they were. */
async function snapshot(trial: Trial) {
  const boxes = await allBoxes(trial.root)
  return { item: await thingsAt(trial.at), to: trial.to && (await thingsAt(trial.to)), boxes: boxes.sort() }
}

async function refused(trial: Trial, run: () => Promise<unknown>, code: string, reason?: string) {
  const before = await snapshot(trial)
  const error = await failureOf(run())
  expect(error).toMatchObject({ name: "ToolError", code, ...(reason && { details: { reason } }) })
  expect(await snapshot(trial)).toEqual(before)
}

/** A disk of a volume that makes no hard link. */
function withoutHardLinks(code: string) {
  const disk = watched(() => {})
  disk.link = async () => {
    throw systemError(code, "no hard link")
  }
  return disk
}

const OCCUPANTS = {
  "a file": (path: string) => writeFile(path, "what was there"),
  "a folder": async (path: string) => {
    await mkdir(path)
    await writeFile(join(path, "kept"), "what was there")
  },
  "an empty folder": (path: string) => mkdir(path),
  "a link": (path: string) => symlink("some-other-target", path),
}

describe("a name that is taken", () => {
  const table = CASES.filter(({ move }) => move === "relocate" || move === "restore").flatMap((row) =>
    Object.keys(OCCUPANTS).map((by) => ({ ...row, by: by as keyof typeof OCCUPANTS })),
  )

  test.each(table)("is left alone by a $move of an item: $kind, taken by $by", async ({ by, prepare }) => {
    const trial = await prepare()
    await OCCUPANTS[by](trial.to!)
    await refused(trial, () => trial.run(realDisk), "invalid_argument", "taken")
  })

  test.each(["a folder", "a link"] as const)("that holds %s is never replaced", async (by) => {
    const trial = await MOVES.relocate!.prepare("full file")
    await OCCUPANTS[by](trial.to!)
    const [item, over] = [await itemAt(trial.at), await itemAt(trial.to!)]
    const run = () => replace(realDisk, item, over, ...bothTrashes(trial.root), REPLACE_FACTS)
    await refused(trial, run, "invalid_argument", "taken")
  })
})

describe("a volume without hard links", () => {
  const files = CASES.filter(({ kind }) => kind === "empty file" || kind === "full file")

  test.each(files.flatMap((row) => ["EPERM", "ENOTSUP"].map((code) => ({ ...row, code }))))(
    "refuses a $move of an item: $kind, on $code, with everything in its place",
    async ({ code, prepare }) => {
      const trial = await prepare()
      await refused(trial, () => trial.run(withoutHardLinks(code)), "invalid_argument", "no_hard_links")
    },
  )

  test.each(["folder", "link to a folder"] as const)("still takes a %s into the trash", async (kind) => {
    const trial = await MOVES.discard!.prepare(kind)
    expect(await trial.run(withoutHardLinks("ENOTSUP"))).toEqual({
      entry: expect.stringContaining(`${PLACE}/.trash/`),
    } as never)
  })
})

describe("a move that the system does not allow", () => {
  const table = CASES.filter(({ move, kind }) => move !== "restore over" && (kind === "folder" || kind === "full file"))

  test.each(table.filter(({ move }) => move !== "restore"))(
    "$move of an item: $kind, out of a folder that may not be written",
    async ({ prepare }) => {
      const trial = await prepare()
      await chmod(dirname(trial.at), 0o500)
      try {
        await refused(trial, () => trial.run(realDisk), "forbidden", "not_writable")
      } finally {
        await chmod(dirname(trial.at), 0o700)
      }
    },
  )

  test.each(["folder", "full file"] as const)("relocate of a %s onto another volume", async (kind) => {
    const trial = await MOVES.relocate!.prepare(kind)
    const step = kind === "folder" ? "rename" : "link"
    const elsewhere = faulty((coming) => coming.op === step && coming.path === trial.at, "EXDEV")
    await refused(trial, () => trial.run(elsewhere.disk), "invalid_argument", "other_volume")
  })

  test("relocate of a link into a folder of another volume, where the system would make it anew", async () => {
    const trial = await MOVES.relocate!.prepare("relative link")
    const disk = watched(() => {})
    disk.lstat = async (path) => {
      const stats = await realDisk.lstat(path)
      return path === dirname(trial.to!) ? Object.assign(stats, { dev: stats.dev + 1n }) : stats
    }
    await refused(trial, () => trial.run(disk), "invalid_argument", "other_volume")
  })

  test.each(["a file", "a link"] as const)("a trash that is %s", async (by) => {
    const trial = await MOVES.discard!.prepare("full file")
    const trash = trashOf(trial.root, PLACE).at
    await (by === "a file" ? writeFile(trash, "") : symlink("../../elsewhere", trash))
    const before = await thingsAt(trial.at)
    expect(await failureOf(trial.run(realDisk))).toMatchObject({
      code: "forbidden",
      details: { reason: "out_of_reach" },
    })
    expect(await thingsAt(trial.at)).toEqual(before)
    expect(await readdir(join(trial.root, "elsewhere"))).toEqual([])
  })
})

describe("what changed after it was checked", () => {
  const written = CASES.filter(({ kind }) => kind === "full file")

  test.each(written)("$move of a file that was written into is stale", async ({ prepare }) => {
    const trial = await prepare()
    await writeFile(trial.at, "other words, and more of them")
    await refused(trial, () => trial.run(realDisk), "stale")
  })

  test.each(written.filter(({ move }) => move === "replace" || move === "restore over"))(
    "$move onto a file that was written into is stale",
    async ({ prepare }) => {
      const trial = await prepare()
      await writeFile(trial.to!, "other words, and more of them")
      await refused(trial, () => trial.run(realDisk), "stale")
    },
  )
})

describe("an earlier call that was interrupted after the new name was made", () => {
  async function half(kind: "full file" | "relative link") {
    const root = await makeDesk()
    const [at, to] = [join(root, PLACE, ITEM), join(root, OTHER_PLACE, DESTINATION)]
    await makeItem(at, kind)
    if (kind === "full file") await link(at, to)
    else await symlink((await thingsAt(at))[0]!.target!, to)
    return { root, at, to }
  }

  test.each(["full file", "relative link"] as const)("gives up the old name of a %s", async (kind) => {
    const { root, at, to } = await half(kind)
    const before = await thingsAt(at)
    const times = (await realDisk.lstat(at)).mtimeNs
    expect(
      await relocate(realDisk, await itemAt(at), to, trashOf(root, PLACE), factsOf(ITEM), trashOf(root, OTHER_PLACE)),
    ).toEqual({})
    expect(await thingsAt(at)).toEqual([])
    expect(isAmong(await thingsAt(to), before[0]!)).toBe(true)
    expect((await realDisk.lstat(to)).mtimeNs / 1_000_000n).toBe(times / 1_000_000n)
    expect(await boxesOf(root, PLACE)).toEqual([])
  })

  test.each(["full file", "relative link"] as const)(
    "keeps the new name of a %s where giving up the old one fails, whatever a link there would answer",
    async (kind) => {
      const { root, at, to } = await half(kind)
      const disk = watched(({ op, path }) => {
        if (op === "link" || op === "symlink" || (op === "rename" && path === at)) {
          throw systemError("EIO", "failed")
        }
      })
      const before = await thingsAt(to)
      const run = relocate(disk, await itemAt(at), to, trashOf(root, PLACE), factsOf(ITEM), trashOf(root, OTHER_PLACE))
      expect(await failureOf(run)).toMatchObject({ code: "upstream_error" })
      expect(await thingsAt(to)).toEqual(before.map((thing) => ({ ...thing, links: expect.any(Number) })))
    },
  )

  test("is finished by a replacement too", async () => {
    const { root, at, to } = await half("full file")
    expect(await replace(realDisk, await itemAt(at), await itemAt(to), ...bothTrashes(root), REPLACE_FACTS)).toEqual({})
    expect(await thingsAt(at)).toEqual([])
    expect(await boxesOf(root, OTHER_PLACE)).toEqual([])
  })

  test("never takes a name that is the same one in another spelling for a second name", async () => {
    const root = await makeDesk()
    const at = join(root, PLACE, "drafts/notes")
    await writeFile(at, "one name")
    const other = join(root, PLACE, "drafts/NOTES")
    // Only a volume that folds case shows one file under both.
    if ((await thingsAt(other)).length === 0) return
    const run = relocate(
      realDisk,
      await itemAt(at),
      other,
      trashOf(root, PLACE),
      factsOf("drafts/notes"),
      trashOf(root, PLACE),
    )
    expect(await failureOf(run)).toMatchObject({ code: "stale" })
    expect((await thingsAt(at))[0]!.content).toBe("one name")
  })
})
