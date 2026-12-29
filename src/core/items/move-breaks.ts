import { parse, resolve, sep } from "node:path"
import { nameKey } from "../layout/names"

/** What parts the names of a path: a backslash does only where the system takes it for a separator. */
const SEPARATORS = sep === "/" ? "/" : /[/\\]/

/**
 * Whether a relative path, followed from a folder `depth` levels below an item,
 * climbs above the item at any point of its way; `depth` is -1 for the folder
 * the item lies in. Such a path breaks when the item moves, also where it comes
 * back in by the item's own name.
 */
export function climbsOut(path: string, depth: number): boolean {
  let level = depth
  for (const name of path.split(SEPARATORS)) {
    if (level < 0) break
    if (name === "..") level -= 1
    else if (name !== "" && name !== ".") level += 1
  }
  return level < 0
}

/**
 * Whether an absolute path passes one of the paths an item is known by, so that
 * it leads nowhere once the item has moved. `places` holds the `nameKey` of
 * each path, since a volume can take another spelling for the same place.
 */
export function leadsInto(path: string, places: ReadonlySet<string>): boolean {
  let way = parse(path).root
  for (const name of path.slice(way.length).split(SEPARATORS)) {
    way = resolve(way, name)
    if (places.has(nameKey(way))) return true
  }
  return false
}
