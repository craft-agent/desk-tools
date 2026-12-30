import { afterEach, describe, expect, test } from "bun:test"
import { mkdirSync, renameSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { removeTemporaryFolders } from "../layout/load.testing"
import type { ToolOptions } from "../tool"
import { context, ensure, execute, formDesk } from "./ensure.testing"
import { cardDesk } from "./known.testing"
import { view } from "./read.testing"

afterEach(removeTemporaryFolders)

const ACME = { area: "Projects", name: "Acme" }

const FIELDS = {
  names: ["AGS"],
  summary: "A shop of garden tools.",
  status: "ended",
  organization: "Acme Holdings",
  links: [{ url: "https://shop.acme.example/", title: "The shop" }],
}

const FOLDERS = ["Projects/Acme/docs", "Projects/Acme/data"]

type Desk = () => Promise<{ root: string; file: string }>

const CASES: [string, Desk, Record<string, unknown>, ToolOptions?][] = [
  ["a new project with its record", () => formDesk(), { ...ACME, ...FIELDS }],
  ["a new project without a record", () => formDesk(), ACME],
  ["a project without a folder", () => formDesk(), { ...ACME, no_folder: true, ...FIELDS }],
  ["a record that was there", () => formDesk(FOLDERS, { "Projects/Acme": { ...FIELDS, mine: 1 } }), ACME],
  ["a broken record that was there", () => formDesk(FOLDERS, { "Projects/Acme": "{" }), ACME],
  ["a folder that comes back to its record", () => formDesk([], { "Projects/Acme": FIELDS }), ACME],
  [
    "a restricted project",
    () => cardDesk([{ name: "Projects", audience: "restricted" }], ["Projects"]),
    { ...ACME, ...FIELDS },
    { clearance: "restricted" },
  ],
]

describe("the project of the result", () => {
  test.each(CASES)("is what view gives right after: %s", async (_, desk, args, options = {}) => {
    const { file } = await desk()
    const result = await ensure(file, args, options)
    expect(result.project).toStrictEqual((await view(file, "Projects/Acme", options)).project)
  })
})

/** A run during which `change` comes right after the checks and before anything is made. */
function overtaken(file: string, change: (root: string) => void, root: string) {
  const ctx = {
    ...context(file),
    get described() {
      change(root)
      return undefined
    },
  }
  return execute(file, { ...ACME, names: ["AGS"] }, ctx)
}

const CARDS_OF_AREA = "cards/Projects"

const write = (root: string, text: string) => {
  mkdirSync(join(root, CARDS_OF_AREA), { recursive: true })
  writeFileSync(join(root, CARDS_OF_AREA, "Acme.json"), text)
}

describe("a record that the call did not get to write", () => {
  test.each([
    ["one that is whole", '{"version":1,"names":["Other"]}', { record: "there", names: ["Other"] }],
    ["one that is broken", "{", { record: "broken", problems: [{ kind: "not_json" }] }],
  ])("is read again where it is %s", async (_, text, shown) => {
    const { root, file } = await formDesk()
    const result = await overtaken(file, (at) => write(at, text), root)
    expect(result).toMatchObject({ recorded: false, project: { ...shown, record_file: "cards/Projects/Acme.json" } })
    expect(result.project).toStrictEqual((await view(file, "Acme")).project)
  })

  test("is none where the folder of the records has become a link", async () => {
    const { root, file } = await formDesk()
    const linked = (at: string) => {
      write(at, '{"version":1}')
      renameSync(join(at, CARDS_OF_AREA), join(at, "Aside"))
      symlinkSync(join(at, "Aside"), join(at, CARDS_OF_AREA))
    }
    const result = await overtaken(file, linked, root)
    expect(result).toMatchObject({ created: true, recorded: false, project: { has_folder: true, record: "none" } })
    expect(Object.keys(result.errors)).toEqual(["record"])
  })
})
