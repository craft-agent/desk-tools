import { putCard } from "../projects/known.testing"
import { peopleDesk } from "./read.testing"

/** The records of the projects on these desks lie in the folder of `putCard`. */
const RECORDS = { records: { folder: "cards" } }

const OTHER = { name: "Other", audience: "restricted" }

/** Where the name `Merger` means something closed, and the same desk without that. */
type AliasCase = {
  closed: string
  entries: object[]
  folders: string[]
  card?: string
  without: object[]
  withoutFolders: string[]
}

export const ALIAS_CASES: AliasCase[] = [
  {
    closed: "a folder",
    entries: [{ name: "Merger", audience: "restricted" }],
    folders: ["Projects/Merger"],
    without: [],
    withoutFolders: [],
  },
  {
    closed: "an entry without a folder",
    entries: [{ name: "Merger", audience: "restricted", folder: "none" }],
    folders: [],
    without: [],
    withoutFolders: [],
  },
  {
    closed: "a record that is left out",
    entries: [OTHER],
    folders: ["Projects/Other"],
    card: "Projects/Merger.json",
    without: [OTHER],
    withoutFolders: ["Projects/Other"],
  },
]

/**
 * A desk with `Acme`, whose record gives it the name `Merger`, and `Beta`, with
 * these records of people.
 */
export async function aliasDesk(
  people: Record<string, object>,
  entries: object[] = [],
  folders: string[] = [],
  card?: string,
) {
  const areas = [{ name: "Projects", projects: entries }]
  const desk = await peopleDesk(people, areas, ["Projects/Acme", "Projects/Beta", ...folders], RECORDS)
  await putCard(desk.root, "Projects/Acme.json", { names: ["Merger"] })
  if (card !== undefined) await putCard(desk.root, card)
  return desk
}
