import type { FormFindings } from "./form"

/** The kinds of finding in a project's folders. */
const FOLDER_KINDS = ["missing", "no_folder", "unknown", "unreadable"] as const

type Kind = (typeof FOLDER_KINDS)[number]

const FIXES: Readonly<Record<Kind, string>> = {
  missing:
    "It comes with the first file that is promoted into it. Where it is the guide, ask the person what it should hold.",
  no_folder: "Tell the person. No tool uses a file or a link in place of such a folder.",
  unknown: "Show it to the person, who says whether it goes or is added to the layout. Move nothing by hand.",
  unreadable: "Tell the person. The folder cannot be read.",
}

/** What puts right each kind of finding that these places have, in the order of the kinds. */
export function fixesFor(places: readonly FormFindings[]): Partial<Record<Kind, string>> {
  const found = new Set<string>(places.flatMap((place) => FOLDER_KINDS.filter((kind) => place[kind] !== undefined)))
  return Object.fromEntries(Object.entries(FIXES).filter(([kind]) => found.has(kind)))
}
