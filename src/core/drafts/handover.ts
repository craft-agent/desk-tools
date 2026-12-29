import { z } from "zod"
import { deskChanged } from "../layout/desk"
import { folderAt } from "../layout/folders"
import { readGuide } from "../layout/guide"
import type { JobPlace } from "./job"

/** The most text the guides of one result hold together. */
export const MAX_GUIDE_BYTES = 32 * 1024

export const handedGuideSchema = z.object({
  path: z.string().describe("The guide, from the desk's root."),
  text: z.string().optional().describe("Its text, to follow for the whole job."),
  state: z
    .enum(["too_long", "refused", "unreadable"])
    .optional()
    .describe(
      'Why its text is not here: "too_long", read it before the first file; "refused", it is no guide or leads where none may lie, so do not read it and tell the person; "unreadable", it cannot be looked at, so tell the person.',
    ),
})

export type HandedGuide = z.infer<typeof handedGuideSchema>

/** A folder whose guide holds for a draft; `id` is what it was found as, the desk's root having none to compare. */
type HoldingPlace = { path: string; folder: string; id?: string }

/** The places whose guides hold for a draft, from the desk's root to the project that owns the job. */
function holdingPlaces({ desk, project }: JobPlace): HoldingPlace[] {
  const { root, guide, areas } = desk.layout
  const places = [{ path: guide, folder: root }]
  if (project === undefined) return places
  const area = areas.find((candidate) => candidate.name === project.area)!
  return [
    ...places,
    { path: `${area.name}/${guide}`, folder: area.path, id: area.id },
    { path: `${project.path}/${guide}`, folder: project.dir, id: project.id },
  ]
}

/**
 * The guides that hold for a draft, from the desk's root on, each whole or not
 * at all. The room of `MAX_GUIDE_BYTES` goes to the nearest one first; one
 * that does not fit is named instead. Fails as `stale` where a folder they
 * were read from is no longer the one that was found.
 */
export async function handedGuides(place: JobPlace, signal?: AbortSignal): Promise<HandedGuide[]> {
  const places = holdingPlaces(place)
  const handed: HandedGuide[] = []
  let left = MAX_GUIDE_BYTES
  for (const { path, folder } of [...places].reverse()) {
    const reading = await readGuide(place.desk, folder, left, signal)
    if (reading.state === "none") continue
    if (reading.state !== "there") {
      handed.unshift({ path, state: reading.state })
      continue
    }
    left -= reading.bytes
    handed.unshift({ path, text: reading.text })
  }
  for (const { folder, id } of places) {
    if (id !== undefined && (await folderAt(folder)) !== id) throw deskChanged()
  }
  return handed
}
