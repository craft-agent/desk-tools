import { basename, posix } from "node:path"
import { nameKey } from "../layout/names"
import { IGNORE_FILE, isCompanion, isLockName, secondIn, type Box, type BoxRecord } from "../moves/box"

/**
 * Whether a file in a trash is no entry, and nothing that a person has to be
 * told of. A folder or a link of such a name is somebody's.
 */
export function isAsideInTrash(name: string, isFile: boolean, names: ReadonlySet<string>): boolean {
  return isFile && (name === IGNORE_FILE || isLockName(name) || isCompanion(name, names))
}

/**
 * Whether what lies at `at` in a box has the name that the record gives, which
 * every move leaves as it was. The further name of a file is no name of its own.
 */
export function isRecorded(box: Box, at: string, { from }: BoxRecord): boolean {
  return at === secondIn(box) || nameKey(basename(at)) === nameKey(posix.basename(from))
}
