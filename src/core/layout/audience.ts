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

/** Whether a caller of this clearance sees what has this audience: the same one and every wider one. */
export function withinClearance(audience: Audience, clearance: Audience): boolean {
  return AUDIENCES.indexOf(audience) <= AUDIENCES.indexOf(clearance)
}
