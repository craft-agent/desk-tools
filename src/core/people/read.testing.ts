import { mkdir, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { readCalls } from "../items/read.testing"
import { deskOf, emptyCommand, INIT_COMMAND } from "../layout/load.testing"
import type { ToolOptions } from "../tool"
import { personReadTool } from "./read"

/** The folder of the records on the desks of these tests. */
export const ROLODEX = "rolodex"

/** The command that empties the trash of the records of people, as the tools of these tests name it. */
export const emptyPeople = (layoutFile: string, person?: string) =>
  `${emptyCommand(layoutFile)}${person === undefined ? "" : ` --person ${person}`}`

export const tool = personReadTool(INIT_COMMAND, emptyPeople)

export const { call, list } = readCalls(tool)

export const find = (file: string, query: string, args: Record<string, unknown> = {}, options: ToolOptions = {}) =>
  call(file, { method: "find", query, ...args }, options)

/** A file among the records: an object is written as a record over the version, text and bytes as they are. */
export async function putPerson(root: string, path: string, content: object | string): Promise<void> {
  const at = join(root, ROLODEX, path)
  await mkdir(dirname(at), { recursive: true })
  const asItIs = typeof content === "string" || Buffer.isBuffer(content)
  await writeFile(at, asItIs ? content : JSON.stringify({ version: 1, ...content }))
}

/** A desk whose layout names a folder for the records of people, with these records by the name of their file. */
export async function peopleDesk(
  people: Record<string, object | string> = {},
  areas: unknown[] = [],
  folders: string[] = [],
  changes: Record<string, unknown> = {},
): Promise<{ root: string; file: string }> {
  const desk = await deskOf(areas, [ROLODEX, ...folders], { people: { folder: ROLODEX }, ...changes })
  for (const [name, content] of Object.entries(people)) await putPerson(desk.root, `${name}.json`, content)
  return desk
}

export const namesOf = (result: Record<string, any>): string[] => result.people.map(({ person }: any) => person)

export const JANE = {
  names: ["Jane Doe", "JD"],
  handles: { github: ["janedoe"], phone: ["+1 555 0100"], email: ["jane@acme.example"], x: [] },
  languages: ["en", "ja"],
  time_zone: "America/New_York",
  notes: ["Short messages."],
}
