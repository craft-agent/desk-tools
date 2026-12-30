import { lstat, readdir, readFile, readlink } from "node:fs/promises"
import { join } from "node:path"

/**
 * Every entry below a folder with what a change would show of it: its kind,
 * number and mode, and for a file its size, times and content.
 */
export async function snapshot(root: string): Promise<Record<string, string>> {
  const found: Record<string, string> = {}
  async function walk(path: string): Promise<void> {
    const at = join(root, path)
    const stats = await lstat(at, { bigint: true })
    const own = [String(stats.ino), String(stats.mode)]
    if (stats.isFile()) own.push(String(stats.size), String(stats.mtimeNs), await readFile(at, "utf8"))
    if (stats.isSymbolicLink()) own.push(await readlink(at))
    if (path !== "") found[path] = own.join(" ")
    if (!stats.isDirectory()) return
    for (const name of (await readdir(at)).sort()) await walk(path === "" ? name : `${path}/${name}`)
  }
  await walk("")
  return found
}

/** The mode bits of what lies at a path of the desk. */
export async function modeOf(root: string, path: string): Promise<number> {
  return (await lstat(join(root, path))).mode & 0o777
}
