import { refusal } from "../layout/desk.testing"
import { deskOf, INIT_COMMAND } from "../layout/load.testing"
import { invoke, type ToolOptions } from "../tool"
import type { Extras } from "../writes/writes.testing"
import { promoteTool } from "./promote"

export const tool = promoteTool(INIT_COMMAND)

export const DOCS = "Projects/Acme/docs"

export type Asked = {
  from: string
  to: string
  replace?: true
  wider_audience?: string
  instruction_files?: true
}

/** Calls the promote tool on the desk of a layout file, as an entry point does. */
export function keep(
  file: string,
  items: Asked[],
  options: ToolOptions = {},
  extras: Extras = {},
): Promise<Record<string, any>> {
  return invoke(tool, { items }, { cwd: "/", options: { layout_file: file, ...options }, ...extras })
}

export const refusedKeep = (file: string, items: Asked[], options: ToolOptions = {}) =>
  refusal(keep(file, items, options))

/** What a call is told is wrong with each of its items, in the order of the call. */
export async function reasonsKept(file: string, items: Asked[], options: ToolOptions = {}): Promise<string[]> {
  const { details } = await refusedKeep(file, items, options)
  const found = details as { refused?: { reason: string }[]; reason: string }
  return found.refused?.map(({ reason }) => reason) ?? [found.reason]
}

/** A project of each audience in one area, and drafts at the root of an audience of their own. */
export function audienceDesk(rootDrafts = "private") {
  const projects = ["public", "shared", "private", "restricted"].flatMap((audience) => [
    { name: `one-${audience}`, audience },
    { name: `two-${audience}`, audience },
  ])
  const folders = projects.map(({ name }) => `Work/${name}`)
  const areas = [{ name: "Work", form: { kept: ["docs"] }, projects }]
  return deskOf(areas, folders, { drafts: { folder: "drafts", audience: rootDrafts } })
}
