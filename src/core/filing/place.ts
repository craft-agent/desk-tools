import type { TrashHome } from "../trash/places"
import type { Destination } from "../writes/destination"

/** What a `to` names: where an item is to go. */
export type Place = {
  /** The home of where it goes: its audience, and the trash that a file which gives way goes into. */
  toHome: TrashHome
  destination: Destination
  /** How many names of the destination, from the first, still belong to the place that the item goes into. */
  intoNames: number
  /** What tells that place from another, as far as the spelling of a `to` does. */
  intoKey: string
}

/** The place that an item goes into, from the desk's root, as its destination spells it. */
export function intoOf({ destination: { path, names }, intoNames }: Pick<Place, "destination" | "intoNames">): string {
  const parts = path.split("/")
  return parts.slice(0, parts.length - names.length + intoNames).join("/")
}

/** A place below a kept folder, whose items go into the project. */
export function intoProject(toHome: TrashHome, destination: Destination): Place {
  return { toHome, destination, intoNames: 0, intoKey: toHome.path }
}
