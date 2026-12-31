import { mkdir, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { temporaryFolder } from "../layout/load.testing"
import type { Disk } from "../moves/disk"
import { watched, type Coming } from "../moves/moves.testing"
import { cloneOf, linksDesk, order } from "./links.testing"

/** A desk on which a run has one link to make, to replace or to take away, beside one that is right. */
export async function scene(change: "make" | "replace" | "take away") {
  const desk = await linksDesk()
  const shop = await cloneOf(desk.code, "shop", "acme/shop")
  const other = await cloneOf(desk.code, "other", "beta/other")
  const web = await cloneOf(desk.code, "web", "acme/web")
  const folder = desk.folderOf()
  const outside = await temporaryFolder()
  await mkdir(folder)
  await symlink(web, join(folder, "web"))
  if (change === "replace") await symlink(other, join(folder, "shop"))
  if (change === "take away") {
    await symlink(shop, join(folder, "shop"))
    await symlink(join(desk.code, "gone"), join(folder, "old"))
  }
  const name = change === "take away" ? "old" : "shop"
  return { ...desk, folder, outside, shop, other, web, name, right: { shop: `-> ${shop}`, web: `-> ${web}` } }
}

export type Scene = Awaited<ReturnType<typeof scene>>

/** How many operations an undisturbed run of a scene has. */
export async function stepsOf(change: Parameters<typeof scene>[0]): Promise<number> {
  const { file } = await scene(change)
  let steps = 0
  await order(file, {}, { disk: watched(() => void (steps += 1)) })
  return steps
}

/** A disk that does `act` once, right before the first operation that `when` takes. */
export function before(when: (coming: Coming) => boolean, act: () => Promise<unknown>): Disk {
  let done = false
  return watched(async (coming) => {
    if (done || !when(coming)) return
    done = true
    await act()
  })
}

/** What a person's thing holds, by which it is found again. */
export const MINE = "mine, byte for byte"

export const writeMine = (path: string) => writeFile(path, MINE, { flag: "wx" })
