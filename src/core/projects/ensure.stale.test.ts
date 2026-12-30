import { afterEach, describe, expect, test } from "bun:test"
import { chmodSync, mkdirSync, readFileSync, renameSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { removeTemporaryFolders } from "../layout/load.testing"
import type { ToolContext } from "../tool"
import { namesIn } from "../writes/writes.testing"
import { context, describeCall, ensure, execute, formDesk, ROOT } from "./ensure.testing"
import { snapshot } from "./tree.testing"

afterEach(removeTemporaryFolders)

const ACME = { area: "Projects", name: "Acme", names: ["AGS"] }

/** A run of a call whose approval showed the desk as it was before `change`. */
async function approvedThen(change: (root: string, file: string) => void, folders: string[] = []) {
  const { root, file } = await formDesk(folders)
  const described = await describeCall(file, ACME, { clearance: "restricted" })
  change(root, file)
  const before = await snapshot(root)
  const run = execute(file, ACME, { ...context(file, { clearance: "restricted" }), described })
  return { root, run, before }
}

/** A run during which `change` comes right after the checks and before anything is made. */
function overtaken(file: string, args: Record<string, unknown>, change: () => void) {
  const ctx: ToolContext = {
    ...context(file),
    get described() {
      change()
      return undefined
    },
  }
  return execute(file, args, ctx)
}

const restrict = (_: string, file: string) => {
  const layout = JSON.parse(readFileSync(file, "utf8"))
  layout.areas[0].projects = [{ name: "Acme", audience: "restricted", folder: "none" }]
  writeFileSync(file, JSON.stringify(layout))
}

const linkArea = (root: string) => {
  renameSync(join(root, "Projects"), join(root, "Aside"))
  symlinkSync("Aside", join(root, "Projects"))
}

const addRecord = (root: string) => {
  mkdirSync(join(root, "cards/Projects"), { recursive: true })
  writeFileSync(join(root, "cards/Projects/Acme.json"), '{"version":1}')
}

describe("what changed between the prompt and the run", () => {
  test.each([
    ["the folder appeared", (root: string) => mkdirSync(join(root, "Projects/Acme")), "stale"],
    ["the layout marked the name as restricted", restrict, "stale"],
    ["the area became a link", linkArea, "layout_error"],
    ["the record appeared", addRecord, "invalid_argument"],
  ])("refuses the call where %s, and nothing is written", async (_, change, code) => {
    const { root, run, before } = await approvedThen(change)
    await expect(run).rejects.toMatchObject({ code })
    expect(await snapshot(root)).toEqual(before)
  })
})

describe("what appears between the checks and the writing", () => {
  test("makes the call stale where it is the folder", async () => {
    const { root, file } = await formDesk()
    const run = overtaken(file, ACME, () => mkdirSync(join(root, "Projects/Acme")))
    await expect(run).rejects.toMatchObject({
      code: "stale",
      message: '"Projects/Acme" appeared while the call ran. Look at the project again, then repeat the call.',
    })
    expect(await namesIn(root, "Projects/Acme")).toEqual([])
    expect(await namesIn(root, "cards")).toEqual([])
  })

  test("is left as it is where it is the record, and the call says what it had made", async () => {
    const { root, file } = await formDesk()
    const result = await overtaken(file, ACME, () => addRecord(root))
    expect(result).toMatchObject({
      created: true,
      recorded: false,
      project: { has_folder: true, record: "there", record_file: "cards/Projects/Acme.json" },
      errors: {
        record:
          'stale: "cards/Projects/Acme.json" appeared while the call ran. Look at the project again, then repeat the call.',
      },
    })
    expect(readFileSync(join(root, "cards/Projects/Acme.json"), "utf8")).toBe('{"version":1}')
    expect(await namesIn(root, "cards/Projects")).toEqual(["Acme.json"])
  })

  test("is thrown where nothing was made, and the record stays", async () => {
    const { root, file } = await formDesk(["Projects/Acme/docs", "Projects/Acme/data", "cards/Projects"])
    const run = overtaken(file, ACME, () => addRecord(root))
    await expect(run).rejects.toMatchObject({ code: "stale" })
    expect(await namesIn(root, "cards/Projects")).toEqual(["Acme.json"])
  })

  test("is nothing where the area became a link", async () => {
    const { root, file } = await formDesk()
    await expect(overtaken(file, ACME, () => linkArea(root))).rejects.toMatchObject({ code: "stale" })
    expect(await namesIn(root, "Aside")).toEqual([])
  })
})

describe.skipIf(ROOT)("a step that fails after a folder was made", () => {
  test("is told of the record, beside what was made", async () => {
    const { root, file } = await formDesk(["cards/Projects"])
    const result = await overtaken(file, ACME, () => chmodSync(join(root, "cards/Projects"), 0o500))
    chmodSync(join(root, "cards/Projects"), 0o700)
    expect(result).toMatchObject({
      created: true,
      made: ["Projects/Acme", "Projects/Acme/docs", "Projects/Acme/data"],
      recorded: false,
    })
    expect([result.project.record, result.project.record_file]).toEqual(["none", undefined])
    expect(result.errors.record).toStartWith('forbidden: What "cards/Projects/Acme.json" needs cannot be made')
    expect(await namesIn(root, "cards/Projects")).toEqual([])
  })

  test("is told of the folders, and the record is written all the same", async () => {
    const { root, file } = await formDesk(["Projects/Acme"])
    const result = await overtaken(file, ACME, () => writeFileSync(join(root, "Projects/Acme/data"), "taken"))
    expect(result).toMatchObject({
      created: false,
      made: ["Projects/Acme/docs", "cards", "cards/Projects"],
      recorded: true,
    })
    expect(Object.keys(result.errors)).toEqual(["folders"])
    expect(result.errors.folders).toStartWith('stale: "Projects/Acme/data" appeared')
  })

  test("is no failure where a required folder has come meanwhile", async () => {
    const { root, file } = await formDesk(["Projects/Acme"])
    const result = await overtaken(file, ACME, () => mkdirSync(join(root, "Projects/Acme/data")))
    expect(result.made).toEqual(["Projects/Acme/docs", "cards", "cards/Projects"])
    expect(result.errors).toBeUndefined()
  })

  test("is thrown where another folder has taken the project's place", async () => {
    const { root, file } = await formDesk(["Projects/Acme"])
    const run = overtaken(file, ACME, () => {
      renameSync(join(root, "Projects/Acme"), join(root, "Aside"))
      mkdirSync(join(root, "Projects/Acme"))
    })
    await expect(run).rejects.toMatchObject({ code: "stale" })
    expect([await namesIn(root, "Projects/Acme"), await namesIn(root, "cards")]).toEqual([[], []])
  })

  test("is thrown where the first required folder cannot be made, and no record is written", async () => {
    const { root, file } = await formDesk(["Projects/Acme"])
    const run = overtaken(file, ACME, () => chmodSync(join(root, "Projects/Acme"), 0o500))
    await expect(run).rejects.toMatchObject({ code: "forbidden", details: { reason: "not_writable" } })
    chmodSync(join(root, "Projects/Acme"), 0o700)
    expect(await namesIn(root, "cards")).toEqual([])
  })
})

describe("two calls at once for one project", () => {
  test.each([
    ["a new one", { ...ACME }],
    ["one without a folder", { ...ACME, no_folder: true }],
  ])("end in one folder and one record: %s", async (_, args) => {
    const { root, file } = await formDesk()
    const runs = await Promise.allSettled([ensure(file, args), ensure(file, args)])
    const done = runs.flatMap((run) => (run.status === "fulfilled" ? [run.value] : []))
    const failed = runs.flatMap((run) => (run.status === "rejected" ? [run.reason.code] : []))
    expect(done.filter((result) => result.recorded)).toHaveLength(1)
    expect(failed.filter((code) => code !== "stale")).toEqual([])
    expect(await namesIn(root, "cards/Projects")).toEqual(["Acme.json"])
    expect(await namesIn(root, "Projects")).toEqual("no_folder" in args ? [] : ["Acme"])
  })
})
