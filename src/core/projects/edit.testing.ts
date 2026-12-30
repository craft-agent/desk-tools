import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { INIT_COMMAND } from "../layout/load.testing"
import { writeCalls } from "./calls.testing"
import { projectEditTool } from "./edit"
import { cardDesk, CARDS } from "./known.testing"

export const tool = projectEditTool(INIT_COMMAND)

export const { call: edit, describeCall, execute, refused } = writeCalls(tool)

export const SHOP = "https://shop.acme.example/"

export const STATUS_PAGE = "https://status.acme.example/"

/** The record of `Acme` as a person wrote it: with keys of their own, in their own order and white space. */
export const HAND = [
  "{",
  '\t"my note":   "keep me",',
  '    "version": 1,',
  '  "names": ["Acme Garden Shop","AGS"],',
  '  "2024": { "turnover": 12345678901234567890, "rate": 1.50 },',
  '  "summary": "The shop of Acme.",',
  '      "organization": "Acme Holdings",',
  `  "links": [ {"label":"main","url":"${SHOP}","title":"The shop"}, {"url":"${STATUS_PAGE}"} ],`,
  '  "zzz": [ ]',
  "}",
].join("\r\n")

/** A desk with a project `Acme` that has this record, and `Beta`, which goes by the name `Shed` too. */
export const editDesk = (record: object | string = HAND, folders: string[] = []) =>
  cardDesk([{ name: "Projects" }], ["Projects/Acme", "Projects/Beta", ...folders], {
    "Projects/Acme": record,
    "Projects/Beta": { names: ["Shed"] },
  })

/** The record's file of `Acme`, from the desk's root. */
export const CARD = `${CARDS}/Projects/Acme.json`

export const recordText = (root: string, project = "Projects/Acme") =>
  readFile(join(root, CARDS, `${project}.json`), "utf8")
