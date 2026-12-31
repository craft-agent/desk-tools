import { afterEach, describe, expect, test } from "bun:test"
import { writeFile } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders, temporaryFolder } from "../layout/load.testing"
import { readPersonFile } from "./record"

afterEach(removeTemporaryFolders)

async function reading(content: unknown) {
  const file = join(await temporaryFolder(), "jane-doe.json")
  await writeFile(file, typeof content === "string" ? content : JSON.stringify(content))
  return readPersonFile(file)
}

const withNames = (keys: Record<string, unknown>) => ({ version: 1, names: ["Jane Doe"], ...keys })

async function problemsOf(content: unknown): Promise<string[]> {
  const read = await reading(content)
  if (read.state !== "broken") throw new Error(`Expected a broken record, got ${read.state}`)
  return read.problems.map(({ kind, where }) => `${kind} ${where}`.trim())
}

const EMPTY = { names: ["Jane Doe"], self: false, handles: {}, languages: [], notes: [], projects: [], otherKeys: [] }

describe("a value that a key takes", () => {
  test.each<[string, Record<string, unknown>, Record<string, unknown>]>([
    ["nothing but the version and a name", {}, {}],
    ["$schema, which is passed over", { $schema: "person.schema.json" }, {}],
    ["one's own record", { self: true }, { self: true }],
    ["no handles", { handles: {} }, {}],
    ["a service without handles", { handles: { github: [] } }, { handles: { github: [] } }],
    [
      "services of any name that has the form",
      { handles: { "my-forge": ["a b"], constructor: ["x"], "2fa": ["y"] } },
      { handles: { "my-forge": ["a b"], constructor: ["x"], "2fa": ["y"] } },
    ],
    ["language tags", { languages: ["ja", "pt-BR", "zh-Hant-TW", "es-419", "pt-br"] }, {}],
    ["notes", { notes: ["Short messages."] }, {}],
    [
      "projects",
      { projects: [{ project: "Projects/Acme" }] },
      { projects: [{ project: "Projects/Acme", roles: [], otherKeys: [] }] },
    ],
    [
      "a project with roles and a note",
      { projects: [{ project: "Projects/Acme Shop", roles: ["design"], note: "Decides." }] },
      { projects: [{ project: "Projects/Acme Shop", roles: ["design"], note: "Decides.", otherKeys: [] }] },
    ],
  ])("is %s", async (_, given, changes) => {
    const { $schema, ...shown } = given
    expect(await reading(withNames(given))).toEqual({
      state: "there",
      record: { ...EMPTY, ...shown, ...changes },
    } as never)
  })

  test.each(["Asia/Tokyo", "America/New_York", "UTC"])("is the time zone %s", async (zone) => {
    expect(await reading(withNames({ time_zone: zone }))).toMatchObject({ record: { timeZone: zone } })
  })
})

describe("a value that a key does not take", () => {
  test.each<[string, Record<string, unknown>, string]>([
    ["names that are no list", { names: "Jane" }, "names"],
    ["no name", { names: [] }, "names"],
    ["a name with a space at either end", { names: [" Jane"] }, "names[0]"],
    ["self that is false", { self: false }, "self"],
    ["handles that are a list", { handles: ["janedoe"] }, "handles"],
    ["handles that are nothing", { handles: null }, "handles"],
    ["a service of capitals", { handles: { GitHub: ["a"] } }, "handles"],
    ["a service with two hyphens", { handles: { "a--b": ["a"] } }, "handles"],
    ["a service with a hyphen at the end", { handles: { "a-": ["a"] } }, "handles"],
    ["handles of a service that are no list", { handles: { github: "a" } }, "handles.github"],
    ["an empty handle", { handles: { github: [""] } }, "handles.github[0]"],
    ["a handle with a line break", { handles: { github: ["a\nb"] } }, "handles.github[0]"],
    ["a handle that is a number", { handles: { phone: [5550100] } }, "handles.phone[0]"],
    ["a language that is a word", { languages: ["japanese"] }, "languages[0]"],
    ["a language with an underscore", { languages: ["pt_BR"] }, "languages[0]"],
    ["a language with an extension", { languages: ["en-u-ca-buddhist"] }, "languages[0]"],
    ["an empty language", { languages: [""] }, "languages[0]"],
    ["a time zone that is not", { time_zone: "Mars/Base" }, "time_zone"],
    ["an empty time zone", { time_zone: "" }, "time_zone"],
    ["a note with a line break", { notes: ["One.\nTwo."] }, "notes[0]"],
    ["a project without a path", { projects: [{}] }, "projects[0].project"],
    ["a project of one name", { projects: [{ project: "Acme" }] }, "projects[0].project"],
    ["a project of three names", { projects: [{ project: "a/b/c" }] }, "projects[0].project"],
    ["a project of no name", { projects: [{ project: "Projects/" }] }, "projects[0].project"],
    ["a project of a dot name", { projects: [{ project: "Projects/.Acme" }] }, "projects[0].project"],
    ["a project that climbs", { projects: [{ project: "../Acme" }] }, "projects[0].project"],
    ["a project with a line separator", { projects: [{ project: "Projects/A\u2028" }] }, "projects[0].project"],
    ["a role that is empty", { projects: [{ project: "a/b", roles: [""] }] }, "projects[0].roles[0]"],
    ["a note of a project that is empty", { projects: [{ project: "a/b", note: "" }] }, "projects[0].note"],
  ])("is %s", async (_, given, where) => {
    expect(await problemsOf(withNames(given))).toEqual([`wrong_value ${where}`])
  })

  test("is the lack of names", async () => {
    expect(await problemsOf({ version: 1 })).toEqual(["wrong_value names"])
  })

  test("is the key __proto__ among the services", async () => {
    const text = '{"version": 1, "names": ["Jane"], "handles": {"__proto__": ["a"]}}'
    expect(await problemsOf(text)).toEqual(["wrong_value handles"])
  })
})

const numbered = (size: number, of: (at: number) => unknown) => Array.from({ length: size }, (_, at) => of(at))

const WIDE = "𠀋"

describe("a limit", () => {
  test.each<[string, number, (size: number) => Record<string, unknown>, string]>([
    ["of the names", 20, (size) => ({ names: numbered(size, () => "a") }), "names"],
    ["of a name", 100, (size) => ({ names: [WIDE.repeat(size)] }), "names[0]"],
    [
      "of the services",
      30,
      (size) => ({ handles: Object.fromEntries(numbered(size, (at) => [`s${at}`, []]) as [string, []][]) }),
      "handles",
    ],
    ["of the handles of a service", 10, (size) => ({ handles: { x: numbered(size, () => "a") } }), "handles.x"],
    ["of a handle", 200, (size) => ({ handles: { x: [WIDE.repeat(size)] } }), "handles.x[0]"],
    ["of the notes", 50, (size) => ({ notes: numbered(size, () => "a") }), "notes"],
    ["of a note", 500, (size) => ({ notes: [WIDE.repeat(size)] }), "notes[0]"],
    ["of the projects", 50, (size) => ({ projects: numbered(size, () => ({ project: "a/b" })) }), "projects"],
    [
      "of the roles",
      10,
      (size) => ({ projects: [{ project: "a/b", roles: numbered(size, () => "a") }] }),
      "projects[0].roles",
    ],
    [
      "of a role",
      100,
      (size) => ({ projects: [{ project: "a/b", roles: [WIDE.repeat(size)] }] }),
      "projects[0].roles[0]",
    ],
    [
      "of a project's note",
      500,
      (size) => ({ projects: [{ project: "a/b", note: WIDE.repeat(size) }] }),
      "projects[0].note",
    ],
  ])("%s holds at %d and not one past it", async (_, limit, of, where) => {
    expect((await reading(withNames(of(limit)))).state).toBe("there")
    expect(await problemsOf(withNames(of(limit + 1)))).toEqual([`wrong_value ${where}`])
  })
})

test("a key that the format does not know breaks nothing and is named by its place", async () => {
  const content = withNames({ nationality: "x", projects: [{ project: "a/b", since: 1 }] })
  expect(await reading(content)).toMatchObject({
    record: { otherKeys: ["nationality"], projects: [{ otherKeys: ["since"] }] },
  })
})

describe("a problem holds no handle", () => {
  const HANDLE = "janedoe"

  test.each<[string, string, string]>([
    ["of a file that is no JSON", `{"version": 1, "handles": {"github": [${HANDLE}]}}`, "not_json"],
    ["of a handle written as a service", `{"version": 1, "handles": {"${HANDLE}@x.example": 1}}`, "wrong_value"],
    [
      "of a handle written twice as a service",
      `{"version": 1, "names": ["J"], "handles": {"${HANDLE}@x": [], "${HANDLE}@x": []}}`,
      "same_key",
    ],
    [
      "of a key twice below a service",
      `{"version": 1, "names": ["J"], "handles": {"github": {"${HANDLE}": 1, "${HANDLE}": 2}}}`,
      "same_key",
    ],
    [
      "of a key twice in a list of handles",
      `{"version": 1, "names": ["J"], "handles": [{"${HANDLE}": 1, "${HANDLE}": 2}]}`,
      "same_key",
    ],
  ])("%s", async (_, text, kind) => {
    const read = await reading(text)
    expect(read).toMatchObject({
      state: "broken",
      problems: expect.arrayContaining([expect.objectContaining({ kind })]),
    })
    expect(JSON.stringify(read)).not.toContain(HANDLE)
  })

  test("but names the service of a key that is given twice", async () => {
    const text = '{"version": 1, "names": ["J"], "handles": {"github": [], "github": []}}'
    expect(await problemsOf(text)).toEqual(["same_key handles.github"])
  })
})
