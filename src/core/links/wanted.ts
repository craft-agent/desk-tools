import { withinClearance } from "../layout/audience"
import { compareNames, isPlainName, nameKey } from "../layout/names"
import type { KnownProject } from "../projects/known"
import { projectsWith } from "../projects/repositories"
import { addressText, segmentsOf, type RepositoryAddress } from "../repositories/address"
import type { Clone } from "../repositories/clones"
import { isAsideName } from "./names"

/**
 * A link that a project wants. `names` are all that its repository can get,
 * whichever other repositories there are; `clones` are those of its
 * repository, the one that a new link leads to first. `elsewhere` is set where
 * the repository is, among all the projects, that of others: their paths.
 */
export type WantedLink = {
  name: string
  names: readonly string[]
  repository: string
  clones: readonly string[]
  elsewhere?: readonly string[]
}

/** `unnamed` are the repositories for which there is no name of a link. */
export type Wanted = { links: WantedLink[]; unnamed: string[] }

/** What stands between the names of an address in the name of a link. */
const JOINT = "--"

/** The names that a repository can get, the shortest first: each with one more name of its address in front. */
function possibleNames({ host, path }: RepositoryAddress): string[] {
  const segments = [host, ...path.split("/")]
  return segments.map((_, at) => segments.slice(-(at + 1)).join(JOINT))
}

/**
 * The name of each repository: the last name of its address, and with it as
 * many of those before it as tell it from every other, the host last.
 * `undefined` where no name does, or it is no plain name. `possible` holds
 * what `possibleNames` gives for each.
 */
function linkNames(possible: readonly (readonly string[])[]): (string | undefined)[] {
  const taken = possible.map(() => 0)
  for (;;) {
    const names = possible.map((all, at) => all[taken[at]!]!)
    const keys = names.map(nameKey)
    const isShared = (at: number) => keys.indexOf(keys[at]!) !== keys.lastIndexOf(keys[at]!)
    const growing = [...possible.keys()].filter((at) => isShared(at) && taken[at]! < possible[at]!.length - 1)
    if (growing.length === 0) {
      return names.map((name, at) => (!isShared(at) && isPlainName(name) && !isAsideName(name) ? name : undefined))
    }
    for (const at of growing) taken[at]! += 1
  }
}

/**
 * The links that a project wants for these clones, which are given with the
 * preferred ones first. A project of a narrower audience than its own counts
 * for nothing, so that the links say what everybody who sees the project may
 * know.
 */
export function wantedLinks(
  projects: readonly KnownProject[],
  project: KnownProject,
  clones: readonly Clone[],
): Wanted {
  const counted = projects.filter((other) => withinClearance(other.audience, project.audience))
  const repositories = new Map<string, { address: RepositoryAddress; clones: string[] }>()
  for (const { path, address } of clones) {
    if (!projectsWith(counted, address).includes(project)) continue
    const key = segmentsOf(address).join("/")
    const repository = repositories.get(key) ?? { address, clones: [] }
    repository.clones.push(path)
    repositories.set(key, repository)
  }
  const own = [...repositories.values()]
  const possible = own.map(({ address }) => possibleNames(address))
  const names = linkNames(possible)
  const wanted: Wanted = { links: [], unnamed: [] }
  for (const [at, { address, clones: paths }] of own.entries()) {
    const name = names[at]
    if (name === undefined) {
      wanted.unnamed.push(addressText(address))
      continue
    }
    const link: WantedLink = { name, names: possible[at]!, repository: addressText(address), clones: paths }
    // Only one of a narrower audience can have what the project does not, the others counting above.
    const having = projectsWith(projects, address)
    if (!having.includes(project)) link.elsewhere = having.map(({ path }) => path)
    wanted.links.push(link)
  }
  wanted.links.sort((a, b) => compareNames(a.name, b.name))
  wanted.unnamed.sort(compareNames)
  return wanted
}
