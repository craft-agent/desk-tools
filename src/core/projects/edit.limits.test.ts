import { afterEach, describe, expect, test } from "bun:test"
import { chmod, mkdir } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders } from "../layout/load.testing"
import { ROOT } from "./calls.testing"
import { edit, editDesk, HAND, refused, SHOP } from "./edit.testing"
import { CARDS } from "./known.testing"
import { snapshot } from "./tree.testing"

afterEach(removeTemporaryFolders)

async function toldOf(args: Record<string, unknown>, record: object | string = HAND, options = {}) {
  const { root, file } = await editDesk(record)
  const before = await snapshot(root)
  const told = await refused(file, { project: "Acme", ...args }, options)
  expect(await snapshot(root)).toEqual(before)
  return told
}

/** A call whose changes are longer than the text of a prompt. */
const LONG = {
  add_names: Array.from({ length: 18 }, (_, at) => `${at}${"n".repeat(90)}`),
  add_links: [{ url: `${SHOP}${"a".repeat(500)}` }],
}

/** A record of almost 64 KiB, the most that one may hold. */
const FULL = { pad: "x".repeat(65_500) }

const INVALID: [Record<string, unknown>, string][] = [
  [{ add_names: Array.from({ length: 19 }, (_, at) => `n${at}`) }, "names"],
  [{ main_name: "" }, "names[0]"],
  [{ add_names: ["a\nb"] }, "names[2]"],
  [{ summary: "s".repeat(501), old_summary: "The shop of Acme." }, "summary"],
  [{ organization: " O", old_organization: "Acme Holdings" }, "organization"],
  [{ add_links: [{ url: "ftp://acme.example/" }] }, "links[2].url"],
  [{ add_links: [{ url: "https://acme.example/", title: "" }] }, "links[2].title"],
]

describe("a record that would not be valid", () => {
  test.each(INVALID)("is not written: %j", async (args, where) => {
    const told = await toldOf(args)
    expect(told.message).toStartWith(`A record cannot hold what the call gives. ${where}: `)
    expect(told).toMatchObject({ code: "invalid_argument", details: { problems: [{ where }] } })
  })

  test("is one that would be larger than a reader takes", async () => {
    expect(await toldOf({ summary: "s".repeat(100) }, FULL)).toEqual({
      code: "invalid_argument",
      message: "A record cannot hold what the call gives. It is larger than 64 KiB.",
      details: { problems: [{ kind: "too_large", detail: "It is larger than 64 KiB." }] },
    })
  })
})

/** A compact record that the written form would make larger than a reader takes. */
const DENSE = { list: Array.from({ length: 20_000 }, () => 1) }

const NOTHING: [Record<string, unknown>, (object | string)?][] = [
  [{}],
  [{ status: "active" }, DENSE],
  [{ shared_name: true }],
  [{ add_names: [], remove_names: [], add_links: [], remove_links: [], clear: [] }],
  [{ summary: "The shop of Acme." }],
  [{ summary: "The shop of Acme.", old_summary: "The shop of Acme." }],
  [{ status: "active" }],
  [{ main_name: "Acme Garden Shop" }],
  [{ clear: ["summary", "organization"] }, {}],
  [{ status: "active" }, {}],
  [{ status: "ended" }, { status: "ended" }],
]

describe("a call that changes nothing", () => {
  test.each(NOTHING)("is refused: %j", async (args, record = HAND) => {
    expect(await toldOf(args, record)).toEqual({
      code: "invalid_argument",
      message: 'The record of "Projects/Acme" says that already.',
      details: { reason: "no_change" },
    })
  })
})

describe("a name that another project has", () => {
  test.each([{ main_name: "shed" }, { add_names: ["Beta"] }])("is not given unasked: %j", async (args) => {
    const name = args.main_name ?? args.add_names![0]
    expect(await toldOf(args)).toEqual({
      code: "invalid_argument",
      message: `"${name}" is a name of Projects/Beta already. Choose another, or say shared_name: true where the person wants both to have it.`,
      details: { reason: "shared_name", names: [{ name, projects: ["Projects/Beta"] }], projects: ["Projects/Beta"] },
    })
  })

  test("is given where the call says so", async () => {
    const { file } = await editDesk()
    const result = await edit(file, { project: "Acme", add_names: ["Shed"], shared_name: true })
    expect(result.project.names).toContain("Shed")
  })

  test.each([
    ["spelled anew", { remove_names: ["Shed"], add_names: ["shed"] }],
    ["moved to the front", { main_name: "Shed" }],
    ["that of the folder", { add_names: ["acme"] }],
  ])("is not asked about where it is one that the project goes by, %s", async (_, args) => {
    const { file } = await editDesk({ names: ["AGS", "Shed"] })
    expect(await edit(file, { project: "Projects/Acme", ...args })).toMatchObject({ changed: ["names"] })
  })

  test("is told after the record was found valid", async () => {
    const told = await toldOf({ add_names: ["Shed", ""] })
    expect(told.details).toHaveProperty("problems")
  })
})

describe.skipIf(ROOT)("a folder that may not be written", () => {
  test.each(["Projects", ".trash"])("is told before anyone is asked: %s", async (folder) => {
    const { root, file } = await editDesk()
    const at = join(root, CARDS, folder)
    await mkdir(at, { recursive: true })
    await chmod(at, 0o500)
    const told = await refused(file, { project: "Acme", ...LONG })
    await chmod(at, 0o700)
    expect(told).toMatchObject({ code: "forbidden", details: { reason: "not_writable" } })
    expect(told.message).toStartWith('What "Projects/Acme" needs cannot be made')
  })
})

describe("changes that a person cannot read whole", () => {
  test.each([
    ["longer than a prompt's text", LONG, {}],
    ["more than the chat shows", { add_links: [{ url: `${SHOP}${"a".repeat(300)}` }] }, { prompt_max_chars: 300 }],
  ])("are refused: %s", async (_, args, options) => {
    expect(await toldOf(args, HAND, options)).toEqual({
      code: "invalid_argument",
      message:
        'The changes to the record of "Projects/Acme" are longer than a person can read in the prompt. Change less in one call, or a person changes the record with their own tools.',
      details: { reason: "too_many" },
    })
  })
})
