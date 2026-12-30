import { ToolError } from "../errors"
import { isLayoutFolder, readItemPath } from "../items/places"
import type { Desk, Project } from "../layout/desk"
import { nameKey } from "../layout/names"
import { projectHome, rootHome, type TrashHome } from "../trash/places"
import { DRAFT_REPOSITORIES, draftNamed, isTracked, keptWay } from "../writes/reach"
import { destinationBelow, outOfReach } from "./kept"
import { intoOf, intoProject, type Place } from "./place"

/** The drafts folder and a draft's own folder, which lead to a draft and have to be there. */
const TO_A_DRAFT = DRAFT_REPOSITORIES

/** The refusal of a `to` that lies below no draft and below no kept folder; in a project it names those. */
function nowhere(to: string, project: Project | undefined): ToolError {
  const ask = `"${to}" is out of reach. Give the path that the item gets, its name included: below a draft, or below one of the kept folders of a project.`
  if (project === undefined) return outOfReach(ask)
  const { kept } = project.form
  if (kept.length === 0) {
    return outOfReach(`${ask} The layout names no folder of "${project.path}" whose files are kept.`)
  }
  return outOfReach(`${ask} In "${project.path}" files are kept below: ${kept.join(", ")}.`, { kept: [...kept] })
}

/** A place below a draft, by the names from the home of the draft. */
function inDraft(toHome: TrashHome, names: string[], to: string): Place {
  const way = { names, repositoriesAllowed: DRAFT_REPOSITORIES, isRepository: isTracked }
  const destination = destinationBelow(toHome, way, to)
  const into = intoOf({ destination, intoNames: TO_A_DRAFT })
  const refusal = () => {
    const message = `There is no draft "${into}". Open the draft of the job first.`
    return new ToolError("not_found", message, { details: { reason: "unknown_item" } })
  }
  return {
    toHome,
    destination: { ...destination, needs: { folders: TO_A_DRAFT, refusal } },
    intoNames: TO_A_DRAFT,
    // A volume can fold two spellings into one draft, which only a look at the way tells.
    intoKey: nameKey(into),
  }
}

/**
 * Reads the path that an item is to get, without a look at anything that lies
 * there: something below a draft, or below a kept folder of a project.
 */
export async function draftOrKeptAt(desk: Desk, to: string, signal?: AbortSignal): Promise<Place> {
  const { parts, project } = await readItemPath(desk, to, signal)
  const below = project === undefined ? parts : parts.slice(2)
  const home = project ? projectHome(desk, project) : desk.sight.drafts ? rootHome(desk) : undefined
  if (home === undefined) throw nowhere(to, project)
  if (isLayoutFolder(desk, "drafts", below[0] ?? "")) {
    const draft = draftNamed(desk, home, below)
    if (draft?.kind !== "draft" || draft.names.length <= TO_A_DRAFT) throw nowhere(to, project)
    return inDraft(home, draft.names, to)
  }
  const way = project && keptWay(project, below)
  if (way === undefined) throw nowhere(to, project)
  return intoProject(home, destinationBelow(home, way, to))
}
