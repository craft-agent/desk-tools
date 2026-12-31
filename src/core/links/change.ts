import { join } from "node:path"
import { isGone } from "../layout/folders"
import { isTaken, whyOf } from "../moves/failures"
import { holds, lookAt } from "../moves/identity"
import { giveBack, stepped, type Job } from "../moves/names"
import { judgeEntry, type CloneLink, type LinkFolder } from "./entries"
import { asideName, isAsideName } from "./names"

const CHANGED = "it changed meanwhile and was left"
const ONLY_LINK = "it is the only link to a clone, and was left"

/** Whether a link under a name that is no private one leads to this clone. */
async function isLinkedTo(folder: LinkFolder, clone: string): Promise<boolean> {
  for (const name of await folder.disk.readdir(folder.dir)) {
    if (isAsideName(name)) continue
    const entry = await judgeEntry(folder, name)
    if (entry?.is === "clone" && entry.clone === clone) return true
  }
  return false
}

/** Gives back what was moved aside; to `why` it stayed it adds where it lies, if it could not go back. */
async function givenBack(job: Job, aside: string, at: string, why: string): Promise<string> {
  await giveBack(job, aside, at)
  const { lies, errors } = job.left
  return [
    why,
    ...errors.map(({ code }) => `putting it back failed: ${code}`),
    ...lies.map((left) => `what was there lies at ${left.at}`),
  ].join("; ")
}

/**
 * Removes a link that was judged, from a private name alone: it is renamed
 * there, and has to prove there to be that link and still one that may go.
 * Anything else goes back by a way that replaces nothing, so that no file that
 * another program saved under the name is removed. A link to a clone of the
 * project's may go only if another one is seen to lead there after it was moved
 * aside: one that went by way of it does not by then, and of two runs that each
 * take the other's for the one that stays, one sees that it is not there. Gives
 * why it stayed, or `undefined` where it is gone, also by another hand.
 */
export async function removeLink(folder: LinkFolder, name: string, judged: CloneLink): Promise<string | undefined> {
  const { disk, dir } = folder
  const at = join(dir, name)
  const now = await lookAt(disk, at)
  if (now === undefined) return undefined
  // Looked at once more, since a link that goes while it is looked at seems to be another.
  if (!holds(now, judged.look)) return (await lookAt(disk, at)) && CHANGED
  const hidden = asideName()
  const aside = join(dir, hidden)
  if (await lookAt(disk, aside)) return "no private name is free to move it to"
  const job: Job = { disk, shown: (path) => path, left: { lies: [], errors: [] } }
  try {
    await stepped(job, disk.rename(at, aside), { made: aside, of: at })
  } catch (error) {
    if (isGone(error) && !(await lookAt(disk, at))) return undefined
    throw error
  }
  let why = CHANGED
  try {
    const arrived = await lookAt(disk, aside)
    const still = arrived && holds(arrived, judged.look) ? await judgeEntry(folder, hidden) : undefined
    if (still && still.is !== "persons") {
      if (still.is === "clone" && folder.own.has(still.clone) && !(await isLinkedTo(folder, still.clone))) {
        why = ONLY_LINK
      } else {
        await disk.unlink(aside).catch((error: unknown) => {
          if (!isGone(error)) throw error
        })
        return undefined
      }
    }
    // Another run can have taken it from here by now.
    if ((await lookAt(disk, aside)) === undefined) return undefined
  } catch (error) {
    why = whyOf(error)
  }
  return givenBack(job, aside, at, why)
}

/** Makes the folder of the links where it is not there; one that is there by now stays as it is. */
export async function makeLinkFolder({ disk, dir }: LinkFolder): Promise<void> {
  try {
    await disk.mkdir(dir)
  } catch (error) {
    if (!isTaken(error)) throw error
  }
}

/** Makes a link to a clone. It fails where the name holds anything, so that nothing is replaced. */
export function makeLink({ disk, dir }: LinkFolder, name: string, clone: string): Promise<void> {
  return disk.symlink(Buffer.from(clone, "utf8").toString("latin1"), join(dir, name))
}
