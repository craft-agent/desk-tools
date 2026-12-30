import { readdir, readFile } from "node:fs/promises"
import { join } from "node:path"
import { cardDesk, CARDS } from "../projects/known.testing"
import { box, recordOf } from "./read.testing"

export const CARD_TRASH = `${CARDS}/.trash`
export const ACME_CARD = `${CARDS}/Projects/Acme.json`

/** When the boxes that are made by hand were let go, so that two desks give one answer. */
const WHEN = "2026-01-01T00:00:00.000Z"

/** A box made by hand in the trash of the records, of a file that lay at `from` there. */
export function cardBox(root: string, nth: number, from: string): Promise<string> {
  return box(root, CARDS, nth, recordOf(from, { discarded: WHEN }))
}

/** A desk with the record of `Acme`, and beside it a hidden folder where `closed` says so. */
export function acmeDesk({ closed = false } = {}) {
  const projects = closed ? [{ name: "Vault", audience: "restricted" }] : []
  const folders = ["Projects/Acme", "Projects/Ledger", ...(closed ? ["Projects/Vault"] : [])]
  return cardDesk([{ name: "Projects", projects }], folders, { "Projects/Acme": { names: ["AGS"] } })
}

/** Every file below a folder of the desk with its text, by its path there, the locks aside. */
export async function filesBelow(root: string, path: string): Promise<Record<string, string>> {
  const found = await readdir(join(root, path), { recursive: true, withFileTypes: true }).catch(() => [])
  const files = found.filter((entry) => entry.isFile() && !entry.name.startsWith("."))
  const paths = files.map((entry) => join(entry.parentPath, entry.name)).sort()
  return Object.fromEntries(
    await Promise.all(paths.map(async (at) => [at.slice(root.length + 1), await readFile(at, "utf8")])),
  )
}

/** What `filesBelow` gave, without the files of one entry. */
export function without(files: Record<string, string>, entry: string): Record<string, string> {
  return Object.fromEntries(Object.entries(files).filter(([path]) => !path.startsWith(`${entry}/`)))
}
