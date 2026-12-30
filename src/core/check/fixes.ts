import type { FormFindings } from "./form"
import type { GuideFinding, PlaceGuide } from "./guides"

/** The kinds of finding in a place's folders; `unreadable` is one kind for a folder and for a guide. */
const FOLDER_KINDS = ["missing", "no_folder", "unknown", "unreadable"] as const

/** What is said with any finding in a guide, whatever its kind. */
const ANY_GUIDE_KIND = "every_guide"

type Kind = (typeof FOLDER_KINDS)[number] | GuideFinding["kind"] | typeof ANY_GUIDE_KIND

const FIXES: Readonly<Record<Kind, string>> = {
  missing:
    "It comes with the first file that is promoted into it. Where it is the guide, ask the person what it should hold: the desk-guides skill says how to write one.",
  no_folder: "Tell the person. No tool uses a file or a link in place of such a folder.",
  unknown:
    "Show it to the person, who says whether it goes or is added to the layout. Move nothing by hand: the tool for the trash takes it where it can.",
  missing_path:
    "Correct the path, or ask the person what the line should say now. A file that the guide says to make can be missing.",
  said_above:
    "Take it out here only where the lines around it keep their sense. An agent gets the guide above as well.",
  said_in_several:
    "Put it once into a guide above these projects where everybody who gets that guide may know it. Else leave it.",
  restricted_name:
    "Where it means the project, take the name out. Every agent that gets this guide reads it, also one that may not know of the project.",
  too_long: "Shorten it as the desk-guides skill says, and move what is only looked up into a kept folder.",
  refused:
    "Do not read it, and tell the person. Something of the guide's name is no guide or leads where none may lie.",
  unreadable: "Tell the person. The folder or the guide cannot be read, or the guide is no text.",
  every_guide: "Before you change a guide, show the person the old text beside the new one and wait for their yes.",
}

export const NOT_JUDGED =
  "Whether a guide reads as instructions: that takes the desk-guides skill and the person. Of paths, absolute ones and those outside inline code and links."

/** What puts right each kind of finding that these places have, in the order of the kinds. */
export function fixesFor(places: readonly (FormFindings & Partial<PlaceGuide>)[]): Partial<Record<Kind, string>> {
  const found = new Set<string>(
    places.flatMap((place) => [
      ...FOLDER_KINDS.filter((kind) => place[kind] !== undefined),
      ...(place.guide_findings ?? []).flatMap((finding) => [finding.kind, ANY_GUIDE_KIND]),
    ]),
  )
  return Object.fromEntries(Object.entries(FIXES).filter(([kind]) => found.has(kind)))
}
