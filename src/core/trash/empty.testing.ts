import { link, mkdir, readFile, rm, utimes } from "node:fs/promises"
import { join } from "node:path"
import { openAs } from "../layout/desk.testing"
import { realDisk, type Disk } from "../moves/disk"
import { add, DRAFTS, namesIn, put, writesDesk } from "../writes/writes.testing"
import { emptyTrash, findDoomed, type EmptyOptions, type EmptyScope } from "./empty"
import { realEraseDisk } from "./erase"
import { leftoverBox } from "./read.testing"

export const ACME_TRASH = "Projects/Acme/.trash"

/** A desk with these files let go from Acme's drafts, each with its name as its text. */
export async function letGoFiles(...names: string[]) {
  const desk = await writesDesk()
  for (const name of names) await put(desk.root, `${DRAFTS}/${name}`, name)
  const paths = names.map((name) => `${DRAFTS}/${name}`)
  const discarded = paths.length > 0 ? (await add(desk.file, paths)).discarded : []
  const entries: string[] = discarded.map(({ entry }: { entry: string }) => entry)
  return { ...desk, entries }
}

/** A box of Acme's trash that holds one name of a file, and the file's other name in Acme's docs. */
export async function leftoverDesk() {
  const desk = await letGoFiles()
  await mkdir(join(desk.root, "Projects/Acme/docs"), { recursive: true })
  await leftoverBox(desk.root, "Projects/Acme", "drafts/moved.txt", "docs/moved.txt")
  return { ...desk, other: join(desk.root, "Projects/Acme/docs/moved.txt") }
}

export async function find(
  file: string,
  scope: EmptyScope = {},
  settings: Record<string, string> = {},
  options: EmptyOptions = {},
) {
  return findDoomed(await openAs(file, settings), scope, options)
}

/** What is shown and then deleted, with `meanwhile` happening while the person is asked. */
export async function findAndEmpty(file: string, meanwhile: () => unknown = () => {}, options: EmptyOptions = {}) {
  const doomed = await find(file)
  await meanwhile()
  return emptyTrash(doomed, options)
}

/** A disk of the walk on which the file of a name cannot be removed. */
export const failingAt = (failing: string) => ({
  ...realEraseDisk,
  unlink: (name: string) => {
    if (name === failing) throw Object.assign(new Error(name), { code: "EPERM" })
    realEraseDisk.unlink(name)
  },
})

/** A disk on which `then` happens right after a box is renamed aside. */
export function afterClaim(then: (from: string, to: string) => unknown): Disk {
  return {
    ...realDisk,
    rename: async (from, to) => {
      await realDisk.rename(from, to)
      if (to.includes("/.emptying-")) await then(from, to)
    },
  }
}

/** The boxes and whatever else lies in Acme's trash, its `.gitignore` left out. */
export async function inTrash(root: string): Promise<string[]> {
  return (await namesIn(root, ACME_TRASH)).filter((name) => name !== ".gitignore")
}

/** Writes a file again with the text it has, at a later time: nothing but its time differs. */
export async function touch(path: string, secondsOn: number): Promise<void> {
  const text = await readFile(path)
  await rm(path)
  await put(path, "", text.toString())
  const then = Date.now() / 1000 + secondsOn
  await utimes(path, then, then)
}

/** Gives a file of the desk a further name. */
export const linkIn = (root: string, from: string, to: string) => link(join(root, from), join(root, to))
