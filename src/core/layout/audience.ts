/** Who may see what lies in a place, from the widest to the narrowest; `docs/conventions.md` says who each one is. */
export const AUDIENCES = ["public", "shared", "private", "restricted"] as const

export type Audience = (typeof AUDIENCES)[number]

/** What has no mark gets this one, so that leaving a mark out never widens who sees a place. */
export const DEFAULT_AUDIENCE: Audience = "private"

/** Whether a caller of this clearance sees what has this audience: the same one and every wider one. */
export function withinClearance(audience: Audience, clearance: Audience): boolean {
  return AUDIENCES.indexOf(audience) <= AUDIENCES.indexOf(clearance)
}
