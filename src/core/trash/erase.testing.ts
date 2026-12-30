import { lstat, mkdir, readdir, readFile, readlink } from "node:fs/promises"
import { join, resolve } from "node:path"
import { folderId } from "../layout/folders"
import { temporaryFolder } from "../layout/load.testing"
import { RECORD_FILE } from "../moves/box"
import { put } from "../writes/writes.testing"
import { eraseBox, realEraseDisk, type EraseDisk, type EraseOptions } from "./erase"
import { walkBox } from "./shown"

/** A trash with one box in it, and a folder outside that nothing may touch. */
export async function makeBox() {
  const root = await temporaryFolder()
  const trash = join(root, "trash")
  const at = join(trash, ".emptying-000000000000")
  await put(at, RECORD_FILE, "{}")
  await mkdir(join(at, "item"))
  await put(root, "outside/kept.txt", "kept")
  await put(root, "outside/deep/er.txt", "deeper")
  return { root, trash, at, item: join(at, "item"), outside: join(root, "outside") }
}

/** What a comparison sees of a box right now. */
export async function seenIn(at: string): Promise<Map<string, string>> {
  const compared = new Map<string, string>()
  await walkBox(at, { compared })
  return compared
}

/** Compares a box as it lies there and deletes it, as a run does with one that it has claimed. */
export async function erase(at: string, options: Partial<EraseOptions> = {}) {
  const id = folderId(await lstat(at, { bigint: true }))
  return eraseBox({ at, id }, RECORD_FILE, { compared: await seenIn(at), ...options })
}

export type Change = { op: "unlink" | "rmdir" | "chmod"; path: string }

/** The real disk, keeping by its whole path everything it is asked to take away or to give another mode. */
export function watchedDisk(changes: Partial<EraseDisk> = {}) {
  const asked: Change[] = []
  const note = (op: Change["op"], name: string) => asked.push({ op, path: resolve(process.cwd(), name) })
  const disk: EraseDisk = {
    ...realEraseDisk,
    unlink: (name) => {
      note("unlink", name)
      realEraseDisk.unlink(name)
    },
    rmdir: (name) => {
      note("rmdir", name)
      realEraseDisk.rmdir(name)
    },
    chmodCurrent: (mode) => {
      note("chmod", ".")
      realEraseDisk.chmodCurrent(mode)
    },
    ...changes,
  }
  return { disk, asked }
}

/** Everything below a folder with what it holds, its mode and the time of its last change. */
export async function wholeOf(folder: string): Promise<string[]> {
  const entries: string[] = []
  for (const name of (await readdir(folder)).sort()) {
    const path = join(folder, name)
    const stats = await lstat(path, { bigint: true })
    const holds = stats.isFile()
      ? await readFile(path, "utf8")
      : stats.isSymbolicLink()
        ? await readlink(path)
        : "folder"
    entries.push(`${path} ${stats.mode} ${stats.mtimeNs} ${holds}`)
    if (stats.isDirectory()) entries.push(...(await wholeOf(path)))
  }
  return entries
}
