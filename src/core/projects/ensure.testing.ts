import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { INIT_COMMAND } from "../layout/load.testing"
import { writeCalls } from "./calls.testing"
import { projectEnsureTool } from "./ensure"
import { cardDesk, CARDS } from "./known.testing"

export { context, ROOT } from "./calls.testing"

export const tool = projectEnsureTool(INIT_COMMAND)

export const { call: ensure, describeCall, execute, refused } = writeCalls(tool)

/** The record of a project of these tests, as it lies on the disk. */
export const cardText = (root: string, project: string) => readFile(join(root, CARDS, `${project}.json`), "utf8")

/** A form that requires two folders and the guide. */
const FORM = { kept: ["docs", "data"], required: ["docs", "data", "AGENTS.md"] }

/** A desk with one area of that form and a folder for records. */
export const formDesk = (folders: string[] = [], records: Record<string, object | string> = {}) =>
  cardDesk([{ name: "Projects", form: FORM }], ["Projects", ...folders], records)
