import { INIT_COMMAND } from "../layout/load.testing"
import { writeCalls } from "../projects/calls.testing"
import { personEnsureTool } from "./ensure"

export { records, textOfRecord as recordText, writingDesk as ensureDesk } from "./write.testing"

export const tool = personEnsureTool(INIT_COMMAND)

export const { call: ensure, describeCall, execute, refused } = writeCalls(tool)

/** A call that gives every field. */
export const FULL = {
  person: "jane-doe",
  names: ["Jane Doe", "Jane"],
  handles: { github: ["janedoe"], phone: ["+1 555 0100"] },
  languages: ["en", "ja"],
  time_zone: "America/New_York",
  notes: ["Prefers short messages."],
  projects: [{ project: "acme garden shop", roles: ["design"], note: "Decides on what customers see." }],
  self: true,
}

/** The record that `FULL` writes, byte for byte. */
export const FULL_TEXT = `{
  "version": 1,
  "names": [
    "Jane Doe",
    "Jane"
  ],
  "self": true,
  "handles": {
    "github": [
      "janedoe"
    ],
    "phone": [
      "+1 555 0100"
    ]
  },
  "languages": [
    "en",
    "ja"
  ],
  "time_zone": "America/New_York",
  "notes": [
    "Prefers short messages."
  ],
  "projects": [
    {
      "project": "Projects/Acme",
      "roles": [
        "design"
      ],
      "note": "Decides on what customers see."
    }
  ]
}
`
