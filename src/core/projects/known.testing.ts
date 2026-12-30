import { mkdir, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { openAs } from "../layout/desk.testing"
import { deskOf } from "../layout/load.testing"
import type { ToolOptions } from "../tool"
import { knownProjects, type KnownProjects } from "./known"

/** The folder of the records on the desks of these tests. */
export const CARDS = "cards"

/** A file among the records: an object is written as a record over the version, text and bytes as they are. */
export async function putCard(root: string, path: string, content: object | string = {}): Promise<void> {
  const at = join(root, CARDS, path)
  await mkdir(dirname(at), { recursive: true })
  const asItIs = typeof content === "string" || Buffer.isBuffer(content)
  await writeFile(at, asItIs ? content : JSON.stringify({ version: 1, ...content }))
}

/**
 * A desk whose layout names a folder for the records, with these records by the
 * area and the name of their project, such as `Projects/Acme`.
 */
export async function cardDesk(
  areas: unknown[],
  folders: string[] = [],
  records: Record<string, object | string> = {},
  changes: Record<string, unknown> = {},
): Promise<{ root: string; file: string }> {
  const desk = await deskOf(areas, folders, { records: { folder: CARDS }, ...changes })
  for (const [path, content] of Object.entries(records)) await putCard(desk.root, `${path}.json`, content)
  return desk
}

/** The known projects of the desk as a caller with these settings has them. */
export async function known(file: string, options: ToolOptions = {}): Promise<KnownProjects> {
  return knownProjects(await openAs(file, options))
}

export const pathsOf = ({ projects }: KnownProjects) => projects.map(({ path }) => path)

export const leftOutOf = ({ areas }: KnownProjects) =>
  areas.filter((entry) => entry.leftOut).map(({ area }) => area.name)
