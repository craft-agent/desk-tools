import { OWNER_FOLDER_MODE } from "../layout/folders"
import { realDisk } from "../moves/disk"
import { restore, restoreOver, type Replaced } from "../moves/move"
import { landingAt, moveIntoWay, overFacts, requireRoom, type Landing, type Made } from "../writes/destination"
import { requireSafeSize } from "../writes/look"
import type { OpenedEntry } from "./entry"

/** What of an opened entry its way back takes. */
type Returnable = Pick<OpenedEntry, "path" | "at" | "found" | "replace" | "box" | "home" | "destination">

export type Landed<T> = T & { landing: Landing }

/**
 * An item with the place that it goes back to, refused by a few looks where the
 * way is not the desk's own, the name cannot be had, or the volume or the
 * folders do not allow the move.
 */
export async function landed<T extends Returnable>(item: T): Promise<Landed<T>> {
  const { at, path, box, home, destination } = item
  const landing = await landingAt(destination, item)
  if (landing.over) requireSafeSize(Number(landing.over.found.size ?? 0), path)
  const also = landing.over ? [box.at, home.trash.at] : [box.at]
  await requireRoom({ at, path, into: landing.folder, also })
  return { ...item, landing }
}

/**
 * Moves one item back. The folders that are made for it go again where it does
 * not arrive.
 */
export async function bringBack(item: Landed<Returnable>): Promise<{ made: Made[]; moved: Replaced }> {
  const { at, found, box, home, destination, landing } = item
  const mode = home.trash.closed ? OWNER_FOLDER_MODE : undefined
  return moveIntoWay(destination, mode, async () => {
    const entry = { box, item: { at, found } }
    const { over } = landing
    if (over === undefined) return restore(realDisk, entry, landing.at)
    return restoreOver(realDisk, entry, over, home.trash, await overFacts(landing, over))
  })
}
