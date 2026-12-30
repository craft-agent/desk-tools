import { posix } from "node:path"
import { z } from "zod"
import { deskChanged } from "../layout/desk"
import { realDisk } from "../moves/disk"
import { discard } from "../moves/move"
import { approvedPlan } from "../records/refusals"
import { ANY_TARGET } from "../targets"
import { confirmWrite, defineTool, type CallDescription, type ToolContext, type ToolSpec } from "../tool"
import type { Translations } from "../words"
import { checkMovables } from "../writes/checks"
import { lookAll, type Looked } from "../writes/look"
import { asMessage, itemsPin, requireApproved } from "../writes/prompt"
import type { Movable } from "../writes/reach"
import { runItems } from "../writes/run"
import { wayTo } from "../writes/way"
import { peopleSchema } from "./answer"
import { peopleToChange } from "./folder"
import { meantRecord } from "./meant"
import { fileThere, openPeople } from "./on-desk"
import { recordIn, requireShown } from "./version"

const DESCRIPTION = [
  "Let go of the record of a person, one that was a mistake or that your person does not want any more: nobody is found by it then, and no project changes.",
  "What is outdated in a record is changed with desk_person_edit instead.",
  "The record goes into the trash of these records, and desk_person_restore brings it back until your person empties the trash.",
  "Your person is asked every time; let nothing go unless your person said so.",
].join(" ")

const WRITE = { id: "desk_person_discard", class: "administrative" } as const

const inputSchema = z.strictObject({
  person: z
    .string()
    .describe("The person whose record goes, as desk_person_read names it in person, or a name that nobody else has."),
})

const outputSchema = z.object({
  root: peopleSchema.shape.root,
  person: z.string().describe("The name of the record's file without .json."),
  entry: z.string().describe("The entry in the trash of the records of people, which desk_person_restore takes."),
  newer: z
    .string()
    .optional()
    .describe("Where a file lies that another program saved under the old name meanwhile; it was not discarded."),
})

type Discarding = Movable & Looked

function describeDiscard(person: string, name: string | undefined, item: Discarding): CallDescription {
  return {
    headline: { text: "About to let the record of {person} go", values: { person } },
    facts: [
      ...(name === undefined ? [] : [{ label: "Name", value: name }]),
      { label: "Way back", value: { text: "restorable until a person empties the trash" } },
    ],
    pins: { items: itemsPin([item]) },
  }
}

/**
 * The tool that moves the record of a person into the trash of these records.
 * `initCommand` is the command that makes a layout, as a person types it, which
 * a refusal for the layout names.
 */
export function personDiscardTool(initCommand: string): ToolSpec {
  /** The record that a call means, found and judged by a few looks. */
  async function reached(given: string, ctx: ToolContext) {
    const { desk, home } = await openPeople(ctx, initCommand)
    const meant = meantRecord(await peopleToChange(desk, home.path, ctx.signal), given)
    const there = await fileThere(home, meant.person)
    if (there === undefined) throw deskChanged()
    const { person, file, at } = there
    const name = posix.basename(file)
    const item: Movable = { path: file, at, name, home, from: name, way: await wayTo(desk.layout.root, at, file) }
    await checkMovables([item], [file])
    return { desk, person, item }
  }

  async function checked(given: string, ctx: ToolContext) {
    const { desk, person, item } = await reached(given, ctx)
    const [looked] = await lookAll([item], [item.path], ctx.signal)
    const record = await recordIn(item.at, ctx.signal)
    const description = describeDiscard(person, record?.names[0], looked!)
    requireShown(description, person, ctx.options)
    return { root: desk.layout.root, person, item: looked!, description }
  }

  return defineTool({
    ...WRITE,
    title: "Let the record of a person go",
    intent: "About to let the record of a person go",
    description: DESCRIPTION,
    toolset: "people",
    needsDescription: true,
    input: inputSchema,
    output: outputSchema,
    targets: () => [ANY_TARGET],
    async gate(args, ctx) {
      await reached(args.person, ctx)
    },
    async describe(args, ctx) {
      return (await checked(args.person, ctx)).description
    },
    async execute(args, ctx) {
      const plan = await approvedPlan(ctx, "person", () => checked(args.person, ctx))
      requireApproved(ctx.described, plan.description)
      await confirmWrite(WRITE, ctx, asMessage(plan.description))
      const trashesOf = ({ home }: Discarding) => [home.trash]
      const { done } = await runItems([plan.item], ctx.signal, trashesOf, async ({ at, found, from, measured }) => {
        const facts = { from, bytes: measured.bytes, files: measured.files }
        return discard(realDisk, { at, found }, plan.item.home.trash, facts)
      })
      const { entry, newer } = done[0]!
      return { root: plan.root, person: plan.person, entry, ...(newer !== undefined && { newer }) }
    },
  })
}

/** The translations of the words of `desk_person_discard`. */
export const PERSON_DISCARD_TRANSLATIONS: Translations = {
  ja: {
    "Let the record of a person go": "人の記録をゴミ箱に移す",
    "About to let the record of a person go": "人の記録をゴミ箱に移そうとしています",
    "About to let the record of {person} go": "{person} の記録をゴミ箱に移そうとしています",
    Name: "名前",
    "Way back": "元に戻す",
    "restorable until a person empties the trash": "ゴミ箱を空にするまで戻せます",
  },
}
