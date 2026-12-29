export const ITEM_KINDS = ["folder", "file", "link", "other"] as const

/** What lies at a path, a link not followed. */
export type ItemKind = (typeof ITEM_KINDS)[number]
