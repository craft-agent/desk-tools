import { constants, type BigIntStats } from "node:fs"
import {
  link,
  lstat,
  lutimes,
  mkdir,
  open,
  readdir,
  readlink,
  rename,
  rmdir,
  symlink,
  unlink,
  writeFile,
  type FileHandle,
} from "node:fs/promises"

/**
 * Every operation of a move that changes something, and every look that decides
 * one. A move reaches the disk through this alone, so that a test can let any
 * step fail, or let another program act right before it.
 */
export type Disk = {
  lstat: (path: string) => Promise<BigIntStats>
  /** What a link says, as its bytes with one character each (`latin1`). */
  readlink: (path: string) => Promise<string>
  readdir: (path: string) => Promise<string[]>
  /** Opens to read, with the flags of `node:fs`. */
  open: (path: string, flags: number) => Promise<FileHandle>
  link: (from: string, to: string) => Promise<void>
  rename: (from: string, to: string) => Promise<void>
  /** Makes a link that says these bytes, given as `readlink` gives them. */
  symlink: (target: string, path: string) => Promise<void>
  /** Sets the times of a link itself, in seconds from 1970. */
  lutimes: (path: string, atime: number, mtime: number) => Promise<void>
  /** Makes one folder, never the ones above it. */
  mkdir: (path: string, mode?: number) => Promise<void>
  /** Writes a file that is not there yet. */
  writeNew: (path: string, text: string) => Promise<void>
  unlink: (path: string) => Promise<void>
  rmdir: (path: string) => Promise<void>
}

/** The flags to open a file of a trash to read: no link is followed, and a pipe does not hold the call up. */
export const READ_FLAGS = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK

export const realDisk: Disk = {
  lstat: (path) => lstat(path, { bigint: true }),
  readlink: async (path) => (await readlink(path, { encoding: "buffer" })).toString("latin1"),
  readdir: (path) => readdir(path),
  open: (path, flags) => open(path, flags),
  link: (from, to) => link(from, to),
  rename: (from, to) => rename(from, to),
  symlink: (target, path) => symlink(Buffer.from(target, "latin1"), path),
  lutimes: (path, atime, mtime) => lutimes(path, atime, mtime),
  mkdir: async (path, mode) => {
    await mkdir(path, { mode })
  },
  writeNew: (path, text) => writeFile(path, text, { flag: "wx" }),
  unlink: (path) => unlink(path),
  rmdir: (path) => rmdir(path),
}
