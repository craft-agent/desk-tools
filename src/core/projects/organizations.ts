import { spokenKey } from "../records/names"
import { recordOf, sortedByPath, type KnownProject } from "./known"

/**
 * The organizations that the records of these projects give, by what a name is
 * compared by, each with its first spelling in the order of the paths.
 */
export function organizationsOf(projects: readonly KnownProject[]): Map<string, string> {
  const organizations = new Map<string, string>()
  for (const project of sortedByPath(projects)) {
    const organization = recordOf(project)?.organization
    if (organization === undefined) continue
    const key = spokenKey(organization)
    if (!organizations.has(key)) organizations.set(key, organization)
  }
  return organizations
}
