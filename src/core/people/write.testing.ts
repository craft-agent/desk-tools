import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { putCard } from "../projects/known.testing"
import { snapshot } from "../projects/tree.testing"
import { peopleDesk, ROLODEX } from "./read.testing"

const AREAS = [{ name: "Projects" }, { name: "Vault", audience: "restricted" }]

const FOLDERS = ["Projects/Acme", "Projects/Beta", "Vault/Merger"]

/** A desk with `Acme`, which goes by another name too, `Beta`, a closed project and these records of people. */
export async function writingDesk(people: Record<string, object | string> = {}, changes: Record<string, unknown> = {}) {
  const desk = await peopleDesk(people, AREAS, FOLDERS, { records: { folder: "cards" }, ...changes })
  await putCard(desk.root, "Projects/Acme.json", { names: ["Acme Garden Shop"] })
  return desk
}

/** The text of the record of a person. */
export const textOfRecord = (root: string, person: string) => readFile(join(root, ROLODEX, `${person}.json`), "utf8")

export const records = (root: string) => snapshot(join(root, ROLODEX))
