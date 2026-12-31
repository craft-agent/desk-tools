import { stat } from "node:fs/promises"
import { join, resolve } from "node:path"
import type { ItemKind } from "../items/kind"
import { folderId, isGone } from "../layout/folders"
import type { Disk } from "../moves/disk"
import { lookAt, type Identity } from "../moves/identity"
import { isOwnWay, placesAt, type LinkPlace } from "./places"

/** The folder of the links of one project, with what tells what lies in it. */
export type LinkFolder = {
  disk: Disk
  dir: string
  /** The paths of the found clones, by the `folderId` of their folders. */
  clones: ReadonlyMap<string, string>
  places: readonly LinkPlace[]
  /** The paths of the project's clones: no removal leaves one of them without a link. */
  own: Pick<ReadonlySet<string>, "has">
}

/** A link that may be taken away: to a found clone, or to nothing below a folder for clones. */
export type CloneLink = { look: Identity; ledTo: string } & (
  | { is: "clone"; clone: string }
  /** `stays` where a folder that it leads into could not be looked into. */
  | { is: "dead"; stays: boolean }
)

/** What an entry of the person's is, `leads_to` being the text of a link; neither where it cannot be looked at. */
export type Persons = { is: "persons"; by?: ItemKind; leads_to?: string }

/** What lies under a name in the folder. All but a link to a clone or a dead one is the person's. */
export type Entry = CloneLink | Persons

const personsLink = (ledTo: string): Persons => ({ is: "persons", by: "link", leads_to: ledTo })

/** Whether a text goes back up after a name of its own, where only a look at that name says where it gets. */
function climbsBack(text: string): boolean {
  const names = text.split("/").filter((name) => name !== "" && name !== ".")
  const first = names.findIndex((name) => name !== "..")
  return first >= 0 && names.includes("..", first)
}

/**
 * What a link at whose target nothing is, is: one to a clone that is gone where
 * the way its text names is that of a folder for clones itself.
 */
async function deadLink({ disk, dir, places }: LinkFolder, look: Identity, ledTo: string): Promise<Entry> {
  const path = resolve(dir, ledTo)
  const at = climbsBack(ledTo) ? [] : placesAt(path, places)
  if (at.some(({ read }) => !read)) return { is: "dead", look, ledTo, stays: true }
  for (const place of at) {
    if (await isOwnWay(disk, path, place)) return { is: "dead", look, ledTo, stays: false }
  }
  return personsLink(ledTo)
}

/** The `folderId` of the folder that a path leads to, links followed, or `"nothing"` where nothing is there. */
async function leadsTo(path: string): Promise<string | undefined> {
  try {
    const stats = await stat(path, { bigint: true })
    return stats.isDirectory() ? folderId(stats) : undefined
  } catch (error) {
    return isGone(error) ? "nothing" : undefined
  }
}

async function judged(folder: LinkFolder, path: string): Promise<Entry | undefined> {
  const { disk, clones } = folder
  const look = await lookAt(disk, path)
  if (look === undefined) return undefined
  if (look.kind !== "link") return { is: "persons", by: look.kind }
  // It stopped being a link while it was looked at, as one that another run takes away does.
  if (look.target === undefined) return undefined
  const ledTo = Buffer.from(look.target, "latin1").toString("utf8")
  const reached = await leadsTo(path)
  if (reached === "nothing") return deadLink(folder, look, ledTo)
  const clone = reached === undefined ? undefined : clones.get(reached)
  return clone === undefined ? personsLink(ledTo) : { is: "clone", look, ledTo, clone }
}

/** What an entry of the folder is; `undefined` where nothing is there. One that cannot be looked at is the person's. */
export async function judgeEntry(folder: LinkFolder, name: string): Promise<Entry | undefined> {
  try {
    return await judged(folder, join(folder.dir, name))
  } catch {
    return { is: "persons" }
  }
}
