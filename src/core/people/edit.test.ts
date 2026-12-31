import { afterEach, describe, expect, test } from "bun:test"
import { chmod, readFile } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders } from "../layout/load.testing"
import { context } from "../projects/calls.testing"
import { modeOf } from "../projects/tree.testing"
import { ALL, CARD, describeCall, edit, editDesk, HAND, recordText, tool } from "./edit.testing"
import { find, namesOf } from "./read.testing"

afterEach(removeTemporaryFolders)

/** `HAND` as a change writes it again, with what `change` makes of its value. */
function rewritten(change: (text: string) => string = (text) => text) {
  return change(`{
  "my note": "keep me",
  "version": 1,
  "names": [
    "Jane Doe",
    "Jane"
  ],
  "2024": {
    "rate": 1.50,
    "id": 12345678901234567890
  },
  "handles": {
    "github": [
      "janedoe"
    ],
    "phone": [
      "+1 555 0100"
    ],
    "seen": []
  },
  "languages": [
    "en",
    "ja"
  ],
  "time_zone": "America/New_York",
  "notes": [
    "Short messages.",
    "Writes late."
  ],
  "projects": [
    {
      "project": "Projects/Acme",
      "since": 2020,
      "roles": [
        "design"
      ],
      "note": "Decides."
    }
  ],
  "zzz": []
}
`)
}

const ALL_TEXT = `{
  "my note": "keep me",
  "version": 1,
  "names": [
    "JD",
    "Jane Doe"
  ],
  "self": true,
  "2024": {
    "rate": 1.50,
    "id": 12345678901234567890
  },
  "handles": {
    "github": [
      "jd"
    ],
    "seen": [],
    "telegram": [
      "@jd"
    ]
  },
  "languages": [
    "ja"
  ],
  "notes": [
    "Short messages.",
    "Answers fast."
  ],
  "projects": [
    {
      "project": "Projects/Acme",
      "since": 2020,
      "roles": [
        "lead"
      ]
    },
    {
      "project": "Projects/Beta"
    }
  ],
  "zzz": []
}
`

const ONE: [string, Record<string, unknown>, string[], (text: string) => string][] = [
  [
    "another main name",
    { main_name: "Jane" },
    ["names"],
    (text) => text.replace('"Jane Doe",\n    "Jane"', '"Jane",\n    "Jane Doe"'),
  ],
  ["a further name", { add_names: ["JD"] }, ["names"], (text) => text.replace('"Jane"\n', '"Jane",\n    "JD"\n')],
  ["a name less", { remove_names: ["jane"] }, ["names"], (text) => text.replace(',\n    "Jane"\n', "\n")],
  [
    "a further handle",
    { add_handles: { github: ["jd"] } },
    ["handles"],
    (text) => text.replace('"janedoe"\n', '"janedoe",\n      "jd"\n'),
  ],
  [
    "the last handle of a service less",
    { remove_handles: { phone: ["0015550100"] } },
    ["handles"],
    (text) => text.replace('    "phone": [\n      "+1 555 0100"\n    ],\n', ""),
  ],
  [
    "other languages",
    { languages: ["ja", "en"], old_languages: ["en", "ja"] },
    ["languages"],
    (text) => text.replace('"en",\n    "ja"', '"ja",\n    "en"'),
  ],
  [
    "no languages",
    { clear: ["languages"], old_languages: ["en", "ja"] },
    ["languages"],
    (text) => text.replace('  "languages": [\n    "en",\n    "ja"\n  ],\n', ""),
  ],
  [
    "another time zone",
    { time_zone: "Asia/Tokyo", old_time_zone: "America/New_York" },
    ["time_zone"],
    (text) => text.replace("America/New_York", "Asia/Tokyo"),
  ],
  [
    "a further note",
    { add_notes: ["Answers fast."] },
    ["notes"],
    (text) => text.replace('"Writes late."', '"Writes late.",\n    "Answers fast."'),
  ],
  [
    "no time zone",
    { clear: ["time_zone"], old_time_zone: "America/New_York" },
    ["time_zone"],
    (text) => text.replace('  "time_zone": "America/New_York",\n', ""),
  ],
  ["a note less", { remove_notes: ["Writes late."] }, ["notes"], (text) => text.replace(',\n    "Writes late."', "")],
  [
    "a further project",
    { add_projects: [{ project: "Beta", roles: [], note: "Helps." }] },
    ["projects"],
    (text) =>
      text.replace(
        '"Decides."\n    }\n',
        '"Decides."\n    },\n    {\n      "project": "Projects/Beta",\n      "roles": [],\n      "note": "Helps."\n    }\n',
      ),
  ],
  [
    "a project less",
    { remove_projects: [{ project: "acme garden shop", roles: ["design"], note: "Decides." }] },
    ["projects"],
    (text) => text.replace(/  "projects": \[[\s\S]*\n  \],\n  "zzz"/, '  "zzz"'),
  ],
  [
    "another note of a project",
    {
      remove_projects: [{ project: "Acme", roles: ["design"], note: "Decides." }],
      add_projects: [{ project: "Acme", roles: ["design"], note: "Decides all." }],
    },
    ["projects"],
    (text) => text.replace('"Decides."', '"Decides all."'),
  ],
  [
    "the record of your person",
    { self: true },
    ["self"],
    (text) => text.replace('  "2024"', '  "self": true,\n  "2024"'),
  ],
]

describe("a change", () => {
  test.each(ONE)("of one thing, %s, writes that alone", async (_, args, changed, change) => {
    const { root, file } = await editDesk()
    const result = await edit(file, { person: "jane-doe", ...args })
    expect(result.changed).toEqual(changed)
    expect(await recordText(root)).toBe(rewritten(change))
  })

  test("of everything at once writes it all, and keeps what nobody named", async () => {
    const { root, file } = await editDesk()
    const result = await edit(file, ALL)
    expect(await recordText(root)).toBe(ALL_TEXT)
    expect(result.changed).toEqual(["names", "handles", "languages", "time_zone", "notes", "projects", "self"])
  })

  test("is answered with the person, without a handle, and keeps the version before in the trash", async () => {
    const { root, file } = await editDesk()
    await chmod(join(root, CARD), 0o640)
    const result = await edit(file, ALL)
    expect(result.person).toEqual({
      person: "jane-doe",
      names: ["JD", "Jane Doe"],
      self: true,
      languages: ["ja"],
      notes: ["Short messages.", "Answers fast."],
      projects: [{ project: "Projects/Acme", name: "Acme Garden Shop", roles: ["lead"] }, { project: "Projects/Beta" }],
      services: ["github", "telegram"],
      other_keys: ["2024", "my note", "zzz", "projects[0].since"],
    })
    expect(result.replaced).toStartWith("rolodex/.trash/")
    expect(await readFile(join(root, result.replaced, "item/jane-doe.json"), "utf8")).toBe(HAND)
    expect(await modeOf(root, CARD)).toBe(0o640)
    expect([result.left_out, namesOf(await find(file, "jd"))]).toEqual([["Vault"], ["jane-doe"]])
  })

  test("takes the handles out of a record with the last of them", async () => {
    const { root, file } = await editDesk({ lee: { names: ["Lee"], handles: { github: ["lee"] } } })
    await edit(file, { person: "lee", remove_handles: { github: ["lee"] } })
    expect(JSON.parse(await recordText(root, "lee"))).toEqual({ version: 1, names: ["Lee"] })
  })

  test("meets a service whose name is a number as any other", async () => {
    const { root, file } = await editDesk({ lee: { names: ["Lee"], handles: { "163": ["lee"] } } })
    const call = { person: "lee", add_handles: { "163": ["l"] }, remove_handles: { "163": ["lee"] } }
    expect((await describeCall(file, call)).text!.body).toBe('handles\n- 163: "lee"\n+ 163: "l"')
    await edit(file, call)
    expect(JSON.parse(await recordText(root, "lee")).handles).toEqual({ "163": ["l"] })
  })

  test("is measured by the fields that change", async () => {
    const { file } = await editDesk()
    const args = tool.input.strict().parse({ person: "jane-doe", add_names: ["JD"], add_notes: ["Writes late"] })
    expect(await tool.measure!(args, context(file))).toEqual({ another_person: false, fields: ["names", "notes"] })
  })
})
