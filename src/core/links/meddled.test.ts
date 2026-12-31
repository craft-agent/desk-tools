import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, readdir, readFile, readlink, rename, rm, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders } from "../layout/load.testing"
import { systemError, watched } from "../moves/moves.testing"
import { contents, order } from "./links.testing"
import { before, MINE, scene, stepsOf, writeMine, type Scene } from "./meddled.testing"

afterEach(removeTemporaryFolders)

const CHANGES = ["make", "replace", "take away"] as const

/** What another program does at the name of a link; it throws where it cannot. */
const ACTS: Record<string, (at: string, desk: Scene) => Promise<unknown>> = {
  "saves a file over the name": async (at, { outside }) => {
    await writeFile(join(outside, "beside"), MINE)
    await rename(join(outside, "beside"), at)
  },
  "writes the name anew": async (at) => {
    await rm(at, { recursive: true, force: true })
    await writeMine(at)
  },
  "saves a file where the name is free": writeMine,
  "puts a folder with a file there": async (at) => {
    await rm(at, { recursive: true, force: true })
    await mkdir(at)
    await writeMine(join(at, "inner"))
  },
  "puts a link to elsewhere there": async (at, { outside }) => {
    await rm(at, { recursive: true, force: true })
    await symlink(outside, at)
  },
}

/** The names in the folder that hold what the program saved. */
async function whereSaved({ folder, outside }: Scene): Promise<string[]> {
  const found = await Promise.all(
    (await readdir(folder)).map(async (name) => {
      const at = join(folder, name)
      const read = await readFile(at, "utf8").catch(() => readFile(join(at, "inner"), "utf8").catch(() => undefined))
      return read === MINE || (await readlink(at).catch(() => undefined)) === outside ? [name] : []
    }),
  )
  return found.flat()
}

describe.each([...CHANGES])("a run that is to %s a link, while another program", (change) => {
  test.each(Object.keys(ACTS))("%s before any of its steps, loses nothing", async (act) => {
    const steps = await stepsOf(change)
    let acted = 0
    for (let nth = 1; nth <= steps; nth += 1) {
      const desk = await scene(change)
      const at = join(desk.folder, desk.name)
      let did = false
      const disk = before(
        (coming) => coming.nth === nth,
        () =>
          ACTS[act]!(at, desk).then(
            () => (did = true),
            () => {},
          ),
      )
      const result = await order(desk.file, {}, { disk })
      if (!did) continue
      acted += 1
      const [kept, ...more] = await whereSaved(desk)
      expect([nth, kept, more]).toEqual([nth, expect.any(String), []])
      if (kept !== desk.name) expect(JSON.stringify(result)).toContain(join(desk.folder, kept!))
      await order(desk.file)
      expect(await whereSaved(desk)).toEqual([kept!])
    }
    expect(acted).toBeGreaterThan(0)
  })
})

describe("a file saved right before a link is moved aside", () => {
  test.each(["replace", "take away"] as const)("goes back where it was saved, on a %s", async (change) => {
    const desk = await scene(change)
    const at = join(desk.folder, desk.name)
    const disk = before(
      ({ op, path }) => op === "rename" && path === at,
      () => ACTS["writes the name anew"]!(at, desk),
    )
    const result = await order(desk.file, {}, { disk })
    expect(await readFile(at, "utf8")).toBe(MINE)
    expect(result.projects[0]!.failed).toEqual([{ name: desk.name, why: "it changed meanwhile and was left" }])
  })

  test("stays under the private name where the volume takes no hard link, which the run tells", async () => {
    const desk = await scene("take away")
    const at = join(desk.folder, desk.name)
    const disk = watched(async ({ op, path }) => {
      if (op === "rename" && path === at) await ACTS["writes the name anew"]!(at, desk)
      if (op === "link") throw systemError("ENOTSUP", path)
    })
    const result = await order(desk.file, {}, { disk })
    const [aside] = await whereSaved(desk)
    expect(aside).toStartWith(".unlinking-")
    expect(result.projects[0]!.failed[0]!.why).toBe(
      `it changed meanwhile and was left; putting it back failed: ENOTSUP; what was there lies at ${join(desk.folder, aside!)}`,
    )
    expect((await order(desk.file)).projects).toEqual([])
    expect(await readFile(join(desk.folder, aside!), "utf8")).toBe(MINE)
  })
})

describe("a link made at the wanted name meanwhile", () => {
  async function madeMeanwhile(target: (desk: Scene) => string) {
    const desk = await scene("make")
    const at = join(desk.folder, "shop")
    const disk = before(
      ({ op, path }) => op === "symlink" && path === at,
      () => symlink(target(desk), at),
    )
    return { desk, result: await order(desk.file, {}, { disk }) }
  }

  test("to the same clone is no failure", async () => {
    const { desk, result } = await madeMeanwhile(({ shop }) => shop)
    expect([result.projects, result.in_order]).toEqual([[], 2])
    expect(await contents(desk.folder)).toEqual(desk.right)
  })

  test("to elsewhere is taken and stays", async () => {
    const { desk, result } = await madeMeanwhile(({ outside }) => outside)
    const taken = [{ name: "shop", by: "link", leads_to: desk.outside }]
    expect(result.projects[0]).toMatchObject({ taken, made: [], failed: [] })
    expect(await readlink(join(desk.folder, "shop"))).toBe(desk.outside)
  })

  test("to another clone is told as failed, and the next run replaces it", async () => {
    const { desk, result } = await madeMeanwhile(({ other }) => other)
    expect(result.projects[0]!.failed).toEqual([{ name: "shop", why: "EEXIST" }])
    await order(desk.file)
    expect(await contents(desk.folder)).toEqual(desk.right)
  })
})

describe("the folder of the links", () => {
  test.each([...CHANGES])("gone before any step of a run that is to %s, is made or left alone", async (change) => {
    const steps = await stepsOf(change)
    for (let nth = 1; nth <= steps; nth += 1) {
      const desk = await scene(change)
      const disk = before(
        (coming) => coming.nth === nth,
        () => rm(desk.folder, { recursive: true }),
      )
      await order(desk.file, {}, { disk })
      await order(desk.file)
      expect(await contents(desk.folder)).toEqual(desk.right)
    }
  })

  test.each([...CHANGES])("turned into a link before a step of a run that is to %s, loses nothing", async (change) => {
    const steps = await stepsOf(change)
    for (let nth = 1; nth <= steps; nth += 1) {
      const desk = await scene(change)
      await writeMine(join(desk.outside, desk.name))
      await symlink(desk.outside, join(desk.outside, "web"))
      const own = await contents(desk.outside)
      const disk = before(
        (coming) => coming.nth === nth,
        async () => {
          await rm(desk.folder, { recursive: true })
          await symlink(desk.outside, desk.folder)
        },
      )
      await order(desk.file, {}, { disk })
      expect(await contents(desk.outside)).toMatchObject(own)
    }
  })

  test("that is a link by the time of a change is told, and nothing is done in it", async () => {
    const desk = await scene("make")
    const disk = before(
      ({ op }) => op === "readdir",
      async () => {
        await rm(desk.folder, { recursive: true })
        await symlink(desk.outside, desk.folder)
      },
    )
    const result = await order(desk.file, {}, { disk })
    expect(result.projects).toMatchObject([{ no_folder: true, made: [] }])
    expect(await readdir(desk.outside)).toEqual([])
  })
})

const faultsOf = (runs: Awaited<ReturnType<typeof order>>[]) =>
  runs.flatMap(({ projects }) => projects.flatMap(({ failed, taken }) => [...failed, ...taken]))

describe("two runs at once", () => {
  test.each([...CHANGES])("end alike whenever the other one runs, when one is to %s", async (change) => {
    const steps = await stepsOf(change)
    for (let nth = 1; nth <= steps; nth += 1) {
      const desk = await scene(change)
      let second: Awaited<ReturnType<typeof order>> | undefined
      const disk = before(
        (coming) => coming.nth === nth,
        async () => (second = await order(desk.file)),
      )
      const first = await order(desk.file, {}, { disk })
      expect([nth, ...faultsOf([first, second!])]).toEqual([nth])
      expect(await contents(desk.folder)).toEqual(desk.right)
    }
  })

  test("that start together lose nothing", async () => {
    for (let time = 0; time < 20; time += 1) {
      const desk = await scene(time % 2 === 0 ? "replace" : "take away")
      await writeMine(join(desk.folder, "notes"))
      const runs = await Promise.all([order(desk.file), order(desk.file)])
      expect(faultsOf(runs)).toEqual([])
      expect(await contents(desk.folder)).toEqual({ ...desk.right, notes: MINE })
    }
  })
})
