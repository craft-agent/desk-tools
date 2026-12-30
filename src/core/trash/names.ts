import { randomBytes } from "node:crypto"
import { basename, posix } from "node:path"
import { nameKey } from "../layout/names"
import { IGNORE_FILE, isCompanion, isLockName, secondIn, type Box, type BoxRecord } from "../moves/box"

/** How a box is called that somebody agreed to delete and that is being deleted. */
const EMPTYING_NAME = /^\.emptying-[0-9a-f]{12}$/

export function emptyingName(): string {
  return `.emptying-${randomBytes(6).toString("hex")}`
}

export function isEmptyingName(name: string): boolean {
  return EMPTYING_NAME.test(name)
}

/**
 * Whether what lies in a trash is no entry, and nothing that a person has to be
 * told of: a file by which the trash works or that the system keeps there, or a
 * box that is being deleted. Anything else of such a name is somebody's.
 */
export function isAsideInTrash(name: string, isFile: boolean, names: ReadonlySet<string>): boolean {
  if (!isFile) return isEmptyingName(name)
  return name === IGNORE_FILE || isLockName(name) || isCompanion(name, names)
}

/**
 * Whether what lies at `at` in a box has the name that the record gives, which
 * every move leaves as it was. The further name of a file is no name of its own.
 */
export function isRecorded(box: Box, at: string, { from }: BoxRecord): boolean {
  return at === secondIn(box) || nameKey(basename(at)) === nameKey(posix.basename(from))
}
