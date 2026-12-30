import { z } from "zod"
import { countSchema } from "../items/fields"
import type { Desk } from "../layout/desk"
import { addressText, fits } from "../repositories/address"
import { findClones } from "../repositories/clones"
import { recordOf, type KnownProject, type KnownProjects } from "./known"
import { projectsWith } from "./repositories"

const MAX_SHOWN_CLONES = 200

/** What `view` tells of the clones on this machine, beside the project. */
export const clonesShape = {
  clones: z
    .array(z.object({ repository: z.string(), path: z.string() }))
    .optional()
    .describe("view: the clones on this machine of the repositories that are this project's, by absolute path."),
  clones_total: countSchema.optional().describe("view: how many such clones there are."),
  without_clone: z.array(z.string()).optional().describe("view: what the record names and no clone was found of."),
  clones_unread: z
    .array(z.string())
    .optional()
    .describe(
      "view: folders for clones that are not there, cannot be listed or lead to the desk, as the layout gives them.",
    ),
  clones_incomplete: z
    .literal(true)
    .optional()
    .describe("view: the search for clones stopped at its limit, so that one can be missing."),
}

/**
 * The clones of a project's repositories. No folder is looked at where its
 * record names none, or the layout names no place for clones.
 */
export async function viewedClones(
  desk: Desk,
  { projects }: KnownProjects,
  project: KnownProject,
  signal: AbortSignal | undefined,
) {
  const { repositories = [] } = recordOf(project) ?? {}
  if (repositories.length === 0 || desk.layout.clones.length === 0) return {}
  const { clones, unread, incomplete } = await findClones(desk.layout.clones, desk.layout.root, signal)
  const own = clones.filter(({ address }) => projectsWith(projects, address).includes(project))
  const without = repositories.filter(
    (entry) => !entry.leftOut && !clones.some(({ address }) => fits(entry.address, address)),
  )
  return {
    clones: own.slice(0, MAX_SHOWN_CLONES).map(({ path, address }) => ({ repository: addressText(address), path })),
    clones_total: own.length,
    ...(without.length > 0 && { without_clone: without.map(({ address }) => addressText(address)) }),
    ...(unread.length > 0 && { clones_unread: unread }),
    ...(incomplete && { clones_incomplete: true as const }),
  }
}
