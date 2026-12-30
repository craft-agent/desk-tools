import { fits, segmentsOf, type RepositoryAddress } from "../repositories/address"
import { recordOf, type KnownProject } from "./known"
import { repositoryEntry, type ProjectRecord } from "./record"

/**
 * How many segments of an address a record claims it by: those of the entry
 * with the most that fits, of two alike the one that leaves it out.
 * `undefined` where the record does not claim it.
 */
export function claimOf({ repositories }: ProjectRecord, address: RepositoryAddress): number | undefined {
  const [deciding] = repositories
    .filter((entry) => fits(entry.address, address))
    .map((entry) => ({ segments: segmentsOf(entry.address).length, leftOut: entry.leftOut }))
    .sort((a, b) => b.segments - a.segments || Number(b.leftOut) - Number(a.leftOut))
  return deciding && !deciding.leftOut ? deciding.segments : undefined
}

/**
 * The projects that a repository belongs to: of those that claim it, the ones
 * that name it most exactly. A project whose record is broken claims nothing.
 */
export function projectsWith(projects: readonly KnownProject[], address: RepositoryAddress): KnownProject[] {
  const claims = projects.flatMap((project) => {
    const record = recordOf(project)
    const segments = record && claimOf(record, address)
    return segments === undefined ? [] : [{ project, segments }]
  })
  const most = Math.max(...claims.map(({ segments }) => segments))
  return claims.filter(({ segments }) => segments === most).map(({ project }) => project)
}

/**
 * The paths of the projects whose records name one of these entries alike: the
 * same address, not left out. Nobody shares an entry that leaves a repository
 * out. The entries are new to the project that gets them, so it is none of
 * these.
 */
export function pathsNamingAlike(projects: readonly KnownProject[], texts: readonly string[] = []): string[] {
  const named = texts.map((text) => repositoryEntry(text)!).filter((entry) => !entry.leftOut)
  const namesAlike = (project: KnownProject) => {
    const record = recordOf(project)
    return record !== undefined && named.some(({ address }) => claimOf(record, address) === segmentsOf(address).length)
  }
  return projects.filter(namesAlike).map(({ path }) => path)
}
