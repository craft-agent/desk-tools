import { basename } from "node:path"
import { withinClearance } from "../layout/audience"
import { compareNames, isPlainName, nameKey } from "../layout/names"
import type { KnownProject } from "../projects/known"
import { projectsWith } from "../projects/repositories"
import { addressText, segmentsOf, type RepositoryAddress } from "../repositories/address"
import type { Clone } from "../repositories/clones"
import { isAsideName } from "./names"

/**
 * A link that a project wants. `names` are all that its repository can get,
 * whichever other repositories there are; `clones` are those that it is right
 * to lead to, a new link to the first of them that has none. `elsewhere` is set
 * where the repository is, among all the projects, that of others: their paths.
 */
export type WantedLink = {
  name: string
  names: readonly string[]
  repository: string
  clones: readonly string[]
  elsewhere?: readonly string[]
}

/** What `WantedLink` says of the repository of one clone. */
export type OwnClone = Pick<WantedLink, "names" | "repository" | "elsewhere">

/**
 * `links` have the one of each repository first, then those of its further
 * clones. `unnamed` are the repositories for which there is no name of a link.
 * `own` has every clone of the project's by its path, theirs too.
 */
export type Wanted = { links: WantedLink[]; unnamed: string[]; own: ReadonlyMap<string, OwnClone> }

/** What stands between the names of an address in the name of a link. */
const JOINT = "--"

/** The names that a repository can get, the shortest first: each with one more name of its address in front. */
function possibleNames({ host, path }: RepositoryAddress): string[] {
  const segments = [host, ...path.split("/")]
  return segments.map((_, at) => segments.slice(-(at + 1)).join(JOINT))
}

const isLinkName = (name: string) => isPlainName(name) && !isAsideName(name)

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
      return names.map((name, at) => (!isShared(at) && isLinkName(name) ? name : undefined))
    }
    for (const at of growing) taken[at]! += 1
  }
}

/** The links of further clones that get one: its folder's name is theirs alone and no repository's link. */
function namedByFolder(further: readonly WantedLink[], links: readonly WantedLink[]): WantedLink[] {
  const taken = new Set(links.map(({ name }) => nameKey(name)))
  const keys = further.map(({ name }) => nameKey(name))
  return further.filter(({ name }, at) => {
    const key = keys[at]!
    return isLinkName(name) && !taken.has(key) && keys.indexOf(key) === keys.lastIndexOf(key)
  })
}

/**
 * The links that a project wants for these clones, which are given with the
 * preferred ones first. A repository's own name goes to a clone in a folder of
 * that name, else to the first one; every other clone has the name of its
 * folder. A project of a narrower audience than its own counts for nothing, so
 * that the links say what everybody who sees the project may know.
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
  const links: WantedLink[] = []
  const further: WantedLink[] = []
  const unnamed: string[] = []
  const byPath = new Map<string, OwnClone>()
  for (const [at, { address, clones: paths }] of own.entries()) {
    const told: OwnClone = { names: possible[at]!, repository: addressText(address) }
    // Only one of a narrower audience can have what the project does not, the others counting above.
    const having = projectsWith(projects, address)
    if (!having.includes(project)) told.elsewhere = having.map(({ path }) => path)
    for (const path of paths) byPath.set(path, told)
    const name = names[at]
    if (name === undefined) {
      unnamed.push(told.repository)
      continue
    }
    const folderKey = nameKey(possible[at]![0]!)
    const inNamed = paths.filter((path) => nameKey(basename(path)) === folderKey)
    const leading = inNamed.length > 0 ? inNamed : [paths[0]!]
    links.push({ ...told, name, clones: leading })
    for (const path of paths.filter((other) => other !== leading[0])) {
      // Where the link leads to this one already, its folder's name is for the first.
      const clones = leading.includes(path) ? [path, leading[0]!] : [path]
      further.push({ ...told, name: basename(path), clones })
    }
  }
  const byName = (a: WantedLink, b: WantedLink) => compareNames(a.name, b.name)
  links.sort(byName)
  unnamed.sort(compareNames)
  return { links: [...links, ...namedByFolder(further, links).sort(byName)], unnamed, own: byPath }
}
