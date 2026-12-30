import { afterEach, describe, expect, test } from "bun:test"
import { chmod, mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders } from "../layout/load.testing"
import { ROOT } from "./calls.testing"
import { editDesk, HAND, refused, SHOP } from "./edit.testing"
import { cardDesk, CARDS } from "./known.testing"
import { snapshot } from "./tree.testing"

afterEach(removeTemporaryFolders)

/** The refusal of a call on `Acme`, which leaves the desk as it was. */
async function toldOf(args: Record<string, unknown>, record: object | string = HAND, options = {}) {
  const { root, file } = await editDesk(record)
  const before = await snapshot(root)
  const told = await refused(file, { project: "Acme", ...args }, options)
  expect(await snapshot(root)).toEqual(before)
  return told
}

/** A fault of each later check, which an earlier one comes before. */
const SENSELESS = { summary: "S.", clear: ["summary"] }

describe("the project and its record", () => {
  test("refuses a name that no project has", async () => {
    expect(await toldOf({ project: "Nobody", ...SENSELESS })).toMatchObject({
      code: "not_found",
      details: { reason: "unknown_project" },
    })
  })

  test("refuses a name that several projects have", async () => {
    const { file } = await cardDesk([{ name: "Projects" }, { name: "Work" }], ["Projects/Acme", "Work/Acme"])
    expect(await refused(file, { project: "Acme" })).toMatchObject({ details: { reason: "ambiguous" } })
  })

  test("refuses a project that has no record, before what the call asks for", async () => {
    const { file } = await cardDesk([{ name: "Projects" }], ["Projects/Acme"])
    expect(await refused(file, { project: "Acme", ...SENSELESS })).toEqual({
      code: "not_found",
      message: '"Projects/Acme" has no record. Make one with desk_project_ensure.',
      details: { reason: "no_record" },
    })
  })

  test("refuses a broken record, before what the call asks for", async () => {
    expect(await toldOf(SENSELESS, "{")).toMatchObject({
      code: "invalid_argument",
      message: `The record of "Projects/Acme" is broken. A person puts it right first: ${CARDS}/Projects/Acme.json.`,
      details: { reason: "broken_record", problems: [{ kind: "not_json" }] },
    })
  })

  test("refuses where the folder of the records is no folder", async () => {
    const { root, file } = await cardDesk([{ name: "Projects" }], ["Projects/Acme"])
    await writeFile(join(root, CARDS), "a file")
    expect(await refused(file, { project: "Acme" })).toMatchObject({ details: { reason: "out_of_reach" } })
  })

  test.skipIf(ROOT)("does not call a record missing where its folder cannot be read", async () => {
    const { root, file } = await cardDesk([{ name: "Projects" }], ["Projects/Acme"])
    await mkdir(join(root, CARDS, "Projects"), { recursive: true })
    await chmod(join(root, CARDS, "Projects"), 0o000)
    expect(await refused(file, { project: "Acme" })).toMatchObject({ code: "forbidden" })
    await chmod(join(root, CARDS, "Projects"), 0o700)
  })
})

const SENSE: [Record<string, unknown>, string][] = [
  [SENSELESS, "The call gives summary and clears it too. Do one of the two."],
  [{ organization: "O", clear: ["organization"] }, "The call gives organization and clears it too. Do one of the two."],
  [{ old_summary: "S." }, "old_summary says what goes, and the call neither gives summary nor clears it."],
  [
    { old_organization: "O", summary: "S." },
    "old_organization says what goes, and the call neither gives organization nor clears it.",
  ],
  [{ add_names: ["Yard", "yard"] }, '"yard" is added twice.'],
  [{ main_name: "Yard", add_names: ["Yard"] }, '"Yard" is added twice.'],
  [{ remove_names: ["AGS", "AGS"] }, '"AGS" is taken out twice.'],
  [{ add_names: ["AGS"], remove_names: ["AGS"] }, '"AGS" is both added and taken out. Leave it out of one of the two.'],
  [{ main_name: "AGS", remove_names: ["AGS"] }, '"AGS" is both added and taken out. Leave it out of one of the two.'],
  [{ add_links: [{ url: SHOP }, { url: SHOP, title: "T" }] }, `"${SHOP}" is added twice.`],
  [{ remove_links: [SHOP, SHOP] }, `"${SHOP}" is taken out twice.`],
]

describe("a call that makes no sense by itself", () => {
  test.each(SENSE)("is refused: %j", async (args, message) => {
    expect(await toldOf(args)).toEqual({ code: "invalid_argument", message, details: undefined })
  })

  test("is told before what it replaces", async () => {
    expect((await toldOf({ summary: "New.", add_names: ["a", "a"] })).message).toBe('"a" is added twice.')
  })
})

const another = (field: string) =>
  `The record has another ${field} than the call says. View the project and name in old_${field} what is there.`

const unnamed = (field: string) => `The call replaces the ${field}. Name in old_${field} what is there.`

const HELD = { summary: "The shop of Acme.", organization: "Acme Holdings" }

const OLD: [Record<string, unknown>, "summary" | "organization", string][] = [
  [{ summary: "New." }, "summary", unnamed("summary")],
  [{ clear: ["summary"] }, "summary", unnamed("summary")],
  [{ summary: "New.", old_summary: "The shop of Acme" }, "summary", another("summary")],
  [{ summary: HELD.summary, old_summary: "Other." }, "summary", another("summary")],
  [{ clear: ["summary"], old_summary: "Other." }, "summary", another("summary")],
  [{ organization: "New" }, "organization", unnamed("organization")],
  [{ clear: ["organization"], old_organization: "acme holdings" }, "organization", another("organization")],
]

describe("what a call replaces", () => {
  test.each(OLD)("has to be named as it is: %j", async (args, field, message) => {
    expect(await toldOf(args)).toEqual({
      code: "invalid_argument",
      message,
      details: { reason: "old_value", field, old: HELD[field] },
    })
  })

  test.each([
    { summary: "New.", old_summary: "S." },
    { clear: ["summary"], old_summary: "S." },
  ])("is not named where the record has none: %j", async (args) => {
    expect(await toldOf(args, {})).toEqual({
      code: "invalid_argument",
      message: another("summary"),
      details: { reason: "old_value", field: "summary", old: null },
    })
  })

  test("is told before what it takes out", async () => {
    const told = await toldOf({ summary: "New.", remove_names: ["none"] })
    expect(told.details).toMatchObject({ reason: "old_value" })
  })
})

const takenOut = (what: string, list: string) => `${what} to take out. Give one in ${list} as the record has it.`

const thereAs = (given: string, held: string) =>
  `"${given}" is there already, as "${held}". Take that one out in the same call to spell it another way.`

const LISTS: [Record<string, unknown>, string][] = [
  [{ remove_names: ["Yard"] }, takenOut('The record has no name "Yard"', "remove_names")],
  [{ remove_names: ["Acme Garden"] }, takenOut('The record has no name "Acme Garden"', "remove_names")],
  [{ remove_links: [`${SHOP}x`] }, takenOut(`The record has no link to "${SHOP}x"`, "remove_links")],
  [{ add_names: ["ags"] }, thereAs("ags", "AGS")],
  [{ add_names: ["AGS"] }, thereAs("AGS", "AGS")],
  [{ add_names: ["acme   garden shop"] }, thereAs("acme   garden shop", "Acme Garden Shop")],
  [{ main_name: "ags" }, thereAs("ags", "AGS")],
  [
    { add_links: [{ url: SHOP }] },
    `"${SHOP}" is there already. Take that link out in the same call to give it another title.`,
  ],
  [
    { add_links: [{ url: SHOP, title: "The shop" }], remove_links: [SHOP] },
    `"${SHOP}" is both added and taken out with the title that it has. Leave it out of both lists.`,
  ],
]

describe("what a call takes out and adds", () => {
  test.each(LISTS)("is held against the record: %j", async (args, message) => {
    expect(await toldOf(args)).toEqual({ code: "invalid_argument", message, details: undefined })
  })

  test("is taken out before it is added", async () => {
    const told = await toldOf({ remove_names: ["none"], add_names: ["ags"] })
    expect(told.message).toStartWith('The record has no name "none"')
  })

  test("is judged as added before the record that would come of it", async () => {
    const told = await toldOf({ add_names: ["ags", ""] })
    expect(told.message).toBe(thereAs("ags", "AGS"))
  })
})
