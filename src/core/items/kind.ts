export const ITEM_KINDS = ["folder", "file", "link", "other"] as const

/** What lies at a path, a link not followed. */
export type ItemKind = (typeof ITEM_KINDS)[number]

/** The kind that `lstat` tells of. */
export function kindOf(stats: { isDirectory(): boolean; isFile(): boolean; isSymbolicLink(): boolean }): ItemKind {
  if (stats.isDirectory()) return "folder"
  if (stats.isFile()) return "file"
  return stats.isSymbolicLink() ? "link" : "other"
}
