import { isLonger } from "../records/text"

/** A repository, or a place that holds several, by the host and the path of its address. */
export type RepositoryAddress = { host: string; path: string }

export const MAX_ADDRESS_CHARACTERS = 300

/** A backslash is of a path on a disk, and no address has one. */
const NOT_IN_AN_ADDRESS = /[\s\p{Cc}\\]/u

/** The schemes by which git reaches a server. */
const SERVER_SCHEMES: ReadonlySet<string> = new Set([
  "http",
  "https",
  "ssh",
  "git",
  "git+ssh",
  "ssh+git",
  "ftp",
  "ftps",
])

const URL_FORM = /^([a-z][a-z0-9+.-]*):\/\/(.*)$/i

/** The form `[user@]host:path` of ssh, which git takes where no `/` stands before the colon. */
const SCP_FORM = /^((?:[^@/:]*@)?(?:\[[^\]/]*\]|[^/:[\]]+)):(.*)$/

/** A host with a user and a password in front and a port behind; the group is the host. */
const AUTHORITY = /^(?:.*@)?(\[[^\]]+\]|[^@:[\]]+)(?::\d*)?$/

/** How a path on a disk starts, and the mark that a record puts before an address. */
const NO_HOST_START = /^[.~!]/

const DRIVE_LETTER = /^[a-z]$/i

/** All of them go, so that an address is read again from its own text as it was. */
const GIT_ENDINGS = /(?:\/*\.git)+$/i

type Parts = { authority: string; path: string }

function atFirstSlash(text: string): Parts | undefined {
  const slash = text.indexOf("/")
  return slash < 0 ? undefined : { authority: text.slice(0, slash), path: text.slice(slash + 1) }
}

/** An `@` in the path of this form is taken for the end of a password, which must not pass for a part of the path. */
function scpParts(authority: string, path: string): Parts | undefined {
  if (DRIVE_LETTER.test(authority) || path.startsWith(":") || path.includes("@")) return undefined
  return { authority, path }
}

function partsOf(text: string): Parts | undefined {
  const [, scheme, rest] = URL_FORM.exec(text) ?? []
  if (scheme !== undefined) return SERVER_SCHEMES.has(scheme.toLowerCase()) ? atFirstSlash(rest!) : undefined
  const scp = SCP_FORM.exec(text)
  return scp ? scpParts(scp[1]!, scp[2]!) : atFirstSlash(text)
}

function hostOf(authority: string): string | undefined {
  const host = AUTHORITY.exec(authority)?.[1]?.toLowerCase()
  return host === undefined || NO_HOST_START.test(host) ? undefined : host
}

const withoutOuterSlashes = (path: string) => path.replace(/^\/+|\/+$/g, "")

/**
 * An `@` in a name is what a password with a `/` in it leaves of a URL. Only
 * the last name of several may have one, as that of a version's page does.
 */
function pathOf(text: string): string | undefined {
  const path = withoutOuterSlashes(text).replace(GIT_ENDINGS, "")
  const segments = path.split("/")
  const isNoName = (segment: string) => segment === "" || segment === "." || segment === ".."
  const ofPassword = segments.slice(0, Math.max(1, segments.length - 1)).some((segment) => segment.includes("@"))
  return ofPassword || segments.some(isNoName) ? undefined : path
}

/**
 * The address that a text gives, as git takes it for a remote or as a person
 * copies it; `undefined` where it gives none, as a path on a disk does. A user
 * and a password fall away.
 */
export function repositoryAddress(text: string): RepositoryAddress | undefined {
  if (NOT_IN_AN_ADDRESS.test(text) || isLonger(text, MAX_ADDRESS_CHARACTERS)) return undefined
  const parts = partsOf(text.split(/[?#]/, 1)[0]!)
  if (parts === undefined) return undefined
  const host = hostOf(parts.authority)
  const path = pathOf(parts.path)
  return host === undefined || path === undefined ? undefined : { host, path }
}

export function addressText({ host, path }: RepositoryAddress): string {
  return `${host}/${path}`
}

/** The host and each name of the path, as two addresses are compared by. */
export function segmentsOf(address: RepositoryAddress): string[] {
  return addressText(address).toLowerCase().split("/")
}

/** Whether an entry is an address or lies above it. */
export function fits(entry: RepositoryAddress, address: RepositoryAddress): boolean {
  const below = segmentsOf(address)
  return segmentsOf(entry).every((segment, at) => segment === below[at])
}
