import { join, posix } from "node:path"
import { ToolError } from "../errors"
import { noPermission } from "../items/places"
import type { Desk } from "../layout/desk"
import { isDenied } from "../layout/folders"
import { realDisk } from "../moves/disk"
import { lookAt, type Look } from "../moves/identity"
import { cannotMake, notARecordsFolder } from "../records/write"
import { requireAccess } from "../writes/checks"
import type { KnownProjects } from "./known"

/** What lies at a place of the desk that the caller may look at; `path` names it. */
export async function lookOnDesk(at: string, path: string): Promise<Look | undefined> {
  try {
    return await lookAt(realDisk, at)
  } catch (error) {
    throw isDenied(error) ? noPermission(path) : error
  }
}

/**
 * Fails where the folders of records that lead to `file` cannot be read, since
 * what they hold is then not known. Where the layout names none, there is none.
 */
export async function requireRecords({ desk, known }: { desk: Desk; known: KnownProjects }, file: string | undefined) {
  if (file === undefined) return
  const inArea = posix.dirname(file)
  for (const path of [posix.dirname(inArea), inArea]) {
    const look = await lookOnDesk(join(desk.layout.root, path), path)
    if (look !== undefined && look.kind !== "folder") throw notARecordsFolder(path)
    if (known.unread.includes(path)) throw noPermission(path)
  }
}

/** Fails where the system would not let a folder that a call changes be written, so that nobody is asked about it. */
export async function requireWritable(folders: readonly string[], path: string): Promise<void> {
  for (const at of folders) {
    await requireAccess(at, path).catch((error: unknown) => {
      throw error instanceof ToolError && error.details?.reason === "not_writable" ? cannotMake(path, error) : error
    })
  }
}
