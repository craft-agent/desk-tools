import { posix } from "node:path"
import { z } from "zod"
import { countSchema, nextCursorField, readShape } from "../items/fields"
import { descending, orderBy } from "../items/rows"
import { unreadOf } from "../items/scan"
import { pageRequest, type Order } from "../page"
import { calledSo } from "../records/names"
import type { ToolContext } from "../tool"
import { toDeleteRecord, toFreeSpace, toFreeSpaceField } from "../trash/free-space"
import { readHomes } from "../trash/list"
import { openPeople } from "./on-desk"
import { recordIn, versionOf, type PeopleEmptyCommand } from "./version"

const versionSchema = z.object({
  entry: z.string().describe("The version's own folder in the trash, which desk_person_restore takes."),
  person: z.string().describe("The name of the record's file without .json."),
  name: z.string().optional().describe("The first name in this version, absent where it cannot be read."),
  discarded: z.string().describe("When it came into the trash."),
  days: countSchema.describe("The whole days since then."),
  reason: z
    .enum(["discarded", "replaced", "given_up"])
    .describe(
      "discarded: the record was let go. replaced: a change or a restore put another in its place. given_up: an interrupted write left it in the trash.",
    ),
})

export const versionsShape = {
  entries: z.array(versionSchema).optional().describe("discarded: the versions of this page, the last one first."),
  entries_total: countSchema.optional().describe("discarded: how many versions matched."),
  unread_total: readShape.unread_total.optional(),
  limit_reached: readShape.limit_reached,
  cursor: nextCursorField.describe("list and discarded: gives the next page, there only when there is one."),
  to_free_space: toFreeSpaceField
    .describe(
      "discarded: what frees the space, or with person what deletes the versions of that record alone, which only a person does.",
    )
    .optional(),
}

type VersionsArgs = { person?: string; limit?: number; cursor?: string }

/** A box that holds a version which can go back, with where in it the record lies. */
type Held = { person: string; at: string; path: string; time: number; row: z.input<typeof versionSchema> }

const LAST_FIRST: Order<Held> = orderBy((held) => held.time, descending)

/** What frees what the listed versions take, of one record where the call names it. */
function howToDelete(empty: PeopleEmptyCommand, layoutFile: string, person?: string): string {
  return person === undefined ? toFreeSpace(empty(layoutFile)) : toDeleteRecord(empty(layoutFile, person))
}

/** The answer of `discarded`: the versions in the trash of the records of people. */
export async function answerDiscarded(
  { person, limit, cursor }: VersionsArgs,
  ctx: ToolContext,
  { init, empty }: { init: string; empty: PeopleEmptyCommand },
) {
  const pageOf = pageRequest({ read: "people", method: "discarded", person }, { limit, cursor })
  const { desk, home } = await openPeople(ctx, init)
  const { entries, unread, stopped } = await readHomes([home], Date.now(), ctx.signal)
  const unplaced = [...unread]
  const versions = entries.flatMap(({ row, at }): Held[] => {
    const { entry, from, kind, discarded, days, reason, leftover, empty: isEmpty } = row
    if (leftover || isEmpty) return []
    const owner = versionOf(posix.relative(home.path, from), kind)
    if (owner === undefined) {
      unplaced.push(entry)
      return []
    }
    const shown = { entry, person: owner, discarded, days, reason }
    return [{ person: owner, at: at!, path: entry, time: Date.parse(discarded), row: shown }]
  })
  const wanted = person === undefined ? versions : calledSo(versions, person)
  const page = pageOf(wanted, LAST_FIRST)
  const rows = await Promise.all(
    page.rows.map(async ({ at, row }) => {
      const name = (await recordIn(at, ctx.signal))?.names[0]
      return { ...row, ...(name !== undefined && { name }) }
    }),
  )
  const scan = { found: [], empty: [], unread: unplaced, unreadTotal: unplaced.length, stopped }
  return {
    root: desk.layout.root,
    entries: rows,
    entries_total: wanted.length,
    ...(page.cursor !== undefined && { cursor: page.cursor }),
    ...((unplaced.length > 0 || stopped) && unreadOf(scan)),
    ...(wanted.length > 0 && { to_free_space: howToDelete(empty, desk.layout.file, person) }),
  }
}
