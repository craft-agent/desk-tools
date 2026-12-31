import { INIT_COMMAND } from "../layout/load.testing"
import { writeCalls } from "../projects/calls.testing"
import { personEditTool } from "./edit"
import { ROLODEX } from "./read.testing"
import { textOfRecord, writingDesk } from "./write.testing"

export { records } from "./write.testing"

export const tool = personEditTool(INIT_COMMAND)

export const { call: edit, describeCall, execute, refused } = writeCalls(tool)

/** The record of Jane as a person wrote it: with keys of their own, in their own order and white space. */
export const HAND = [
  "{",
  '\t"my note":   "keep me",',
  '    "version": 1,',
  '  "names": ["Jane Doe","Jane"],',
  '  "2024": { "rate": 1.50, "id": 12345678901234567890 },',
  '  "handles": { "github": ["janedoe"], "phone": ["+1 555 0100"], "seen": [] },',
  '  "languages": ["en", "ja"],',
  '      "time_zone": "America/New_York",',
  '  "notes": ["Short messages.", "Writes late."],',
  '  "projects": [ {"project":"Projects/Acme","since":2020,"roles":["design"],"note":"Decides."} ],',
  '  "zzz": [ ]',
  "}",
].join("\r\n")

/** The desk of `writingDesk`, with the record of Jane where no others are given. */
export const editDesk = (people: Record<string, object | string> = { "jane-doe": HAND }) => writingDesk(people)

export const CARD = `${ROLODEX}/jane-doe.json`

export const recordText = (root: string, person = "jane-doe") => textOfRecord(root, person)

/** A call that changes every field of `HAND`. */
export const ALL = {
  person: "jane-doe",
  main_name: "JD",
  remove_names: ["Jane"],
  add_handles: { telegram: ["@jd"], github: ["jd"] },
  remove_handles: { github: ["janedoe"], phone: ["+1 555 0100"] },
  languages: ["ja"],
  old_languages: ["en", "ja"],
  clear: ["time_zone"],
  old_time_zone: "America/New_York",
  add_notes: ["Answers fast."],
  remove_notes: ["Writes late."],
  add_projects: [{ project: "Beta" }, { project: "Acme", roles: ["lead"] }],
  remove_projects: [{ project: "Projects/Acme", roles: ["design"], note: "Decides." }],
  self: true,
}
