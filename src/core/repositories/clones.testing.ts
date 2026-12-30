import { writeFile } from "node:fs/promises"
import { join } from "node:path"
import { gitForm } from "../items/read.testing"
import type { WalkBudget } from "../items/walk"
import type { ClonePlace } from "../layout/clone-places"
import { temporaryFolder } from "../layout/load.testing"
import { addressText } from "./address"
import { findClones, type FoundClones } from "./clones"

/** A folder of the form of a clone, whose settings are this text or name `github.com/acme/<name>`. */
export async function clone(root: string, path: string, settings?: string | Buffer): Promise<void> {
  await gitForm(root, `${path}/.git`)
  const url = `https://github.com/acme/${path.split("/").at(-1)}.git`
  await writeFile(join(root, path, ".git", "config"), settings ?? `[remote "origin"]\n\turl = ${url}\n`)
}

/** A new folder for clones, and the place of the layout that it is. */
export async function place(given = "~/code") {
  const at = await temporaryFolder()
  return { at, places: [{ given, at }] }
}

const below = (root: string, path: string) => path.slice(root.length + 1)

/** Each clone as `<path below root> <address>`. */
export const shownClones = (root: string, { clones }: FoundClones) =>
  clones.map(({ path, address }) => `${below(root, path)} ${addressText(address)}`.trim())

/** The path of each clone below root. */
export const clonePaths = (root: string, { clones }: FoundClones) => clones.map(({ path }) => below(root, path))

/** A search beside a desk of its own, which no place meets. */
export async function search(places: readonly ClonePlace[], budget?: WalkBudget, signal?: AbortSignal) {
  return findClones(places, await temporaryFolder(), signal, budget)
}

export const pathsBelow = async (root: string, at = root) => clonePaths(root, await search([{ given: at, at }]))
