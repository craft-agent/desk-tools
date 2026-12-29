import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { deskOf, temporaryFolder } from "./load.testing"

export const TEXT = "Do the work.\n"

/** Writes a file with the folders on the way, and gives its path. */
export async function file(path: string, content: string | Buffer = TEXT): Promise<string> {
  await mkdir(join(path, ".."), { recursive: true })
  await writeFile(path, content)
  return path
}

/** A desk with the project `Work/Acme`, whose folder is `place`, and a folder outside it. */
export async function acmeDesk() {
  const { root, file: layout } = await deskOf([{ name: "Work" }], ["Work/Acme"])
  return { root, layout, outside: await temporaryFolder(), place: join(root, "Work", "Acme") }
}

export type AcmeDesk = Awaited<ReturnType<typeof acmeDesk>>
