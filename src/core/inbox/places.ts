import type { Dirent } from "node:fs"
import { join } from "node:path"
import { throwIfAborted } from "../abort"
import { isRepository } from "../items/git-ties"
import {
  heldName,
  isLayoutFolder,
  isLink,
  outOfReach,
  readEntries,
  readItemPath,
  type ItemPlace,
} from "../items/places"
import { BATCH_SIZE } from "../items/walk"
import type { Desk } from "../layout/desk"
import { folderAt } from "../layout/folders"

/** An item of the inbox; `source` is the name of the folder it lies in, `null` for one that lies loose. */
export type InboxItem = ItemPlace & { source: string | null }

/** What lies directly in the inbox: the items without a source, and the names of the sources' folders. */
type Inbox = { loose: InboxItem[]; sources: string[] }

function itemOf({ layout }: Desk, source: string | null, name: string): InboxItem {
  const path = [layout.folders.inbox, ...(source === null ? [] : [source]), name].join("/")
  return { path, at: join(layout.root, path), name, source }
}

/**
 * Whether an entry of the inbox is its trash: the folder that the layout's name
 * leads to, however the volume spells it. One that keeps case apart can hold a
 * further folder of such a spelling, which is a source's.
 */
async function isTrash(desk: Desk, inbox: string, name: string): Promise<boolean> {
  if (!isLayoutFolder(desk, "trash", name)) return false
  const id = await folderAt(join(inbox, name))
  return id !== undefined && id === (await folderAt(join(inbox, desk.layout.folders.trash)))
}

/**
 * What an entry directly in the inbox is. A folder there is a source's unless
 * it is the trash or a repository, which moves whole or not at all and is
 * therefore one loose item.
 */
async function kindOf(desk: Desk, inbox: string, entry: Dirent): Promise<"trash" | "source" | "loose"> {
  if (await isTrash(desk, inbox, entry.name)) return "trash"
  return entry.isDirectory() && !(await isRepository(join(inbox, entry.name))) ? "source" : "loose"
}

/** The inbox as it lies on the disk, its trash left out, or `"unread"` where it cannot be known. */
export async function readInbox(desk: Desk, signal?: AbortSignal): Promise<Inbox | "unread"> {
  const inbox = join(desk.layout.root, desk.layout.folders.inbox)
  const entries = await readEntries(inbox, signal)
  if (entries === "unread") return "unread"
  const found: Inbox = { loose: [], sources: [] }
  for (let from = 0; from < entries.length; from += BATCH_SIZE) {
    throwIfAborted(signal)
    const batch = entries.slice(from, from + BATCH_SIZE)
    const kinds = await Promise.all(batch.map((entry) => kindOf(desk, inbox, entry)))
    for (const [at, { name }] of batch.entries()) {
      if (kinds[at] === "source") found.sources.push(name)
      if (kinds[at] === "loose") found.loose.push(itemOf(desk, null, name))
    }
  }
  return found
}

/** The items of one source's folder, or `"unread"` where they cannot be known. */
export async function sourceItems(desk: Desk, source: string, signal?: AbortSignal): Promise<InboxItem[] | "unread"> {
  const { root, folders } = desk.layout
  const entries = await readEntries(join(root, folders.inbox, source), signal)
  return entries === "unread" ? entries : entries.map(({ name }) => itemOf(desk, source, name))
}

/**
 * The item that a path from the desk's root names, which may not be there: a
 * path that no item has is refused without a look at what lies there.
 */
export async function inboxItemAt(desk: Desk, path: string, signal?: AbortSignal): Promise<InboxItem> {
  const { parts } = await readItemPath(desk, path, signal)
  const { root, folders } = desk.layout
  const [first = "", second, third] = parts
  const inInbox = desk.sight.inbox && parts.length <= 3 && isLayoutFolder(desk, "inbox", first)
  if (!inInbox || second === undefined) throw outOfReach(path, "item")

  const inbox = join(root, folders.inbox)
  if (await isLink(inbox)) throw outOfReach(path, "item")
  const held = await heldName(inbox, second)
  const folder = join(inbox, held)
  if (await isTrash(desk, inbox, held)) throw outOfReach(path, "item")
  const isFolder = (await folderAt(folder)) !== undefined
  if (third === undefined) {
    // A folder here is a source's, and an item only where it is a repository.
    if (isFolder && !(await isRepository(folder))) throw outOfReach(path, "item")
    return itemOf(desk, null, held)
  }
  // Nothing lies below the trash's name but in a further folder of such a spelling.
  if (!isFolder && isLayoutFolder(desk, "trash", second)) throw outOfReach(path, "item")
  if ((await isLink(folder)) || (await isRepository(folder))) throw outOfReach(path, "item")
  return itemOf(desk, held, await heldName(folder, third))
}
