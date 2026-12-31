import { join, relative, sep } from "node:path"
import type { ClonePlace } from "../layout/clone-places"
import { isGone } from "../layout/folders"
import type { Disk } from "../moves/disk"
import type { Clone } from "../repositories/clones"
import { reachedPlace } from "../repositories/places"

/** A folder for clones: as the layout gives it, as a search reaches it, and whether the search could look into it. */
export type LinkPlace = { at: string; reached?: string; read: boolean }

/** Each place for clones; `unread` are those, as the layout gives them, that a search could not look into. */
export function linkPlaces(
  places: readonly ClonePlace[],
  root: string,
  unread: readonly string[],
): Promise<LinkPlace[]> {
  return Promise.all(
    places.map(async ({ given, at }) => {
      const reached = await reachedPlace(at, root)
      return { at, reached, read: reached !== undefined && !unread.includes(given) }
    }),
  )
}

export const isAtOrBelow = (path: string, base: string) => path === base || path.startsWith(`${base}${sep}`)

/** The places that a path is or lies below, told by its spelling alone. */
export function placesAt(path: string, places: readonly LinkPlace[]): LinkPlace[] {
  return places.filter(({ at, reached }) => [at, reached].some((base) => base !== undefined && isAtOrBelow(path, base)))
}

/**
 * Whether the way from a place to a path below it is the place's own, as far as
 * there are folders on it. One that passes a link or a mount inside the place
 * leads elsewhere, whatever its spelling says.
 */
export async function isOwnWay(disk: Disk, path: string, { at, reached = at }: LinkPlace): Promise<boolean> {
  const names = relative(isAtOrBelow(path, reached) ? reached : at, path).split(sep)
  const { dev } = await disk.lstat(reached)
  let folder = reached
  for (const name of names.filter((part) => part !== "")) {
    folder = join(folder, name)
    const stats = await disk.lstat(folder).catch((error: unknown) => {
      if (isGone(error)) return undefined
      throw error
    })
    if (!stats?.isDirectory()) return !stats?.isSymbolicLink()
    if (stats.dev !== dev) return false
  }
  return true
}

/** The clones by the order of the places they lie in, those of one place as they were given. */
export function inPlaceOrder(clones: readonly Clone[], places: readonly LinkPlace[]): Clone[] {
  const rank = ({ path }: Clone) => places.findIndex((place) => placesAt(path, [place]).length > 0)
  return [...clones].sort((a, b) => rank(a) - rank(b))
}
