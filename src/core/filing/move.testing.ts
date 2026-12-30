import { readdir, utimes } from "node:fs/promises"
import { basename, join } from "node:path"
import { refusal } from "../layout/desk.testing"
import { INIT_COMMAND, makeFolders } from "../layout/load.testing"
import { LOCK_FILE } from "../moves/box"
import { realDisk } from "../moves/disk"
import { systemError, watched } from "../moves/moves.testing"
import { invoke, type ToolOptions } from "../tool"
import { writesDesk, type Extras } from "../writes/writes.testing"
import { inboxMoveTool } from "./move"
import type { Asked } from "./promote.testing"

export const tool = inboxMoveTool(INIT_COMMAND)

/** The draft of a job in `Acme`, which `jobDesk` has opened. */
export const JOB = "Projects/Acme/drafts/20260401-site-launch"

/** The desk of the writes, with the draft of a job. */
export async function jobDesk() {
  const desk = await writesDesk()
  await makeFolders(desk.root, JOB)
  return desk
}

/** Calls the move tool on the desk of a layout file, as an entry point does. */
export function sort(
  file: string,
  items: Asked[],
  options: ToolOptions = {},
  extras: Extras = {},
): Promise<Record<string, any>> {
  return invoke(tool, { items }, { cwd: "/", options: { layout_file: file, ...options }, ...extras })
}

export const refusedSort = (file: string, items: Asked[], options: ToolOptions = {}) =>
  refusal(sort(file, items, options))

/** What a call is told is wrong with each of its items, in the order of the call. */
export async function reasonsSorted(file: string, items: Asked[], options: ToolOptions = {}): Promise<string[]> {
  const { details } = await refusedSort(file, items, options)
  const found = details as { refused?: { reason: string }[]; reason: string }
  return found.refused?.map(({ reason }) => reason) ?? [found.reason]
}

/** Makes every lock on a desk old, as after the time in which what a dead call left is taken over. */
async function ageLocksOn(root: string): Promise<void> {
  for (const path of await readdir(root, { recursive: true })) {
    if (basename(path).startsWith(LOCK_FILE)) await utimes(join(root, path), 0, 0)
  }
}

/**
 * Runs a call on the desk at `root` as a process that dies right after it has
 * renamed the old name `from` into the trash: nothing it does to the disk after
 * that happens.
 */
export async function dyingOnceLetGo(root: string, from: string, run: () => Promise<unknown>): Promise<void> {
  const at = join(root, from)
  let dead = false
  const disk = watched(
    () => {
      if (dead) throw systemError("EIO", "the process is dead")
    },
    ({ op, path }) => {
      if (op === "rename" && path === at) dead = true
    },
  )
  const alive = { ...realDisk }
  Object.assign(realDisk, disk)
  try {
    await run().catch(() => {})
  } finally {
    Object.assign(realDisk, alive)
  }
  await ageLocksOn(root)
}
