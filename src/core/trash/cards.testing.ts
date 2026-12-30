import { readdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { cardDesk, CARDS } from "../projects/known.testing"
import { box, boxName, recordOf } from "./read.testing"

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

const CLOSED = { name: "Key", audience: "restricted" }

/** The ways the record of `Merger` can be hidden from a caller, with the area it lies in. */
export const HIDING = {
  "a hidden folder": {
    area: "Projects",
    areas: [{ name: "Projects", projects: [{ name: "Merger", audience: "restricted" }] }],
    folders: ["Projects/Merger"],
  },
  "a hidden entry without a folder": {
    area: "Projects",
    areas: [{ name: "Projects", projects: [{ name: "Merger", audience: "restricted", folder: "none" }] }],
    folders: [],
  },
  "a closed area": {
    area: "Vault",
    areas: [{ name: "Projects" }, { name: "Vault", audience: "restricted" }],
    folders: ["Vault/Key"],
  },
  "an orphan in a partly closed area": {
    area: "Projects",
    areas: [{ name: "Projects", projects: [CLOSED] }],
    folders: ["Projects/Key"],
  },
}

export type HidingWay = keyof typeof HIDING

export const HIDING_WAYS = Object.keys(HIDING) as HidingWay[]

/** The box and the file of the hidden record, where there is one; the box of Acme's record is there on every desk. */
export const HIDDEN_ENTRY = `${CARD_TRASH}/${boxName(2)}`
export const SEEN_ENTRY = `${CARD_TRASH}/${boxName(1)}`
export const hiddenCard = (way: HidingWay) => `${CARDS}/${HIDING[way].area}/Merger.json`

/** A desk with a draft, a record and an entry that the caller sees, and `Merger` hidden in this way where it is `there`. */
export async function hidingDesk(way: HidingWay, there: boolean) {
  const { area, areas, folders } = HIDING[way]
  const records = { "Projects/Acme": {}, ...(there && { [`${area}/Merger`]: { names: ["Big Deal"] } }) }
  const desk = await cardDesk(areas, ["Projects/Acme/drafts", ...folders], records)
  await writeFile(join(desk.root, "Projects/Acme/drafts/a.txt"), "a")
  await cardBox(desk.root, 1, "Projects/Acme.json")
  if (there) await cardBox(desk.root, 2, `${area}/Merger.json`)
  return desk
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
