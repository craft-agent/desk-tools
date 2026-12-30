/** Who may see what lies in a place, from the widest to the narrowest; `docs/conventions.md` says who each one is. */
export const AUDIENCES = ["public", "shared", "private", "restricted"] as const

export type Audience = (typeof AUDIENCES)[number]

/** Who each audience is, in the words of the table in `docs/conventions.md`. */
export const AUDIENCE_SEEN_BY: Readonly<Record<Audience, string>> = {
  public: "everyone; it may be published",
  shared: "the person, their agents, and those who work on the project, such as a team or a client",
  private: "the person and their agents, with the services that these work with",
  restricted: "the person and the callers they name; it is sent to no further service",
}

/** What has no mark gets this one, so that leaving a mark out never widens who sees a place. */
export const DEFAULT_AUDIENCE: Audience = "private"

/** A place as far as who sees it tells, known by the `folderId` of its folder where it has one. */
export type AudiencePlace = { audience: Audience; id?: string }

/** The audiences whose places each have people or callers of their own, so that two of them are not alike. */
const OWN_PEOPLE: readonly Audience[] = ["shared", "restricted"]

/**
 * Whether what moves from one place to another would be seen by someone new, as
 * the marks alone tell: every step up the table, and every way between two
 * places that are both shared or both restricted.
 */
export function reachesWider(from: AudiencePlace, to: AudiencePlace): boolean {
  if (from.id !== undefined && from.id === to.id) return false
  const [was, will] = [from, to].map(({ audience }) => AUDIENCES.indexOf(audience))
  return will! < was! || (will === was && OWN_PEOPLE.includes(to.audience))
}

/** Whether a caller of this clearance sees what has this audience: the same one and every wider one. */
export function withinClearance(audience: Audience, clearance: Audience): boolean {
  return AUDIENCES.indexOf(audience) <= AUDIENCES.indexOf(clearance)
}
