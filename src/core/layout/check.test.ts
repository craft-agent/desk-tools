import { describe, expect, test } from "bun:test"
import { checkLayout, versionProblem } from "./check"
import { publicProblems } from "./problems"
import { layoutFileSchema, type LayoutFile } from "./schema"

function file(changes: Record<string, unknown> = {}): LayoutFile {
  return layoutFileSchema.parse({
    version: 1,
    root: "~/Desk",
    drafts: { folder: "drafts" },
    inbox: { folder: "inbox" },
    trash: { folder: ".trash" },
    areas: [],
    ...changes,
  })
}

function places(changes: Record<string, unknown>): string[] {
  return checkLayout(file(changes)).problems.map(({ kind, where }) => `${kind} ${where}`)
}

describe("checkLayout names", () => {
  test("refuses every name that is no plain name, where it stands", () => {
    const changes = {
      drafts: { folder: "a/b" },
      inbox: { folder: "" },
      trash: { folder: ".." },
      guide: ".agents",
      form: { kept: ["x/y"], other: [" "] },
      areas: [{ name: ".", form: { kept: ["\n"] }, projects: [{ name: "a ", form: { other: ["/"] } }] }],
    }
    expect(places(changes)).toEqual([
      "bad_name drafts.folder",
      "bad_name inbox.folder",
      "bad_name trash.folder",
      "bad_name guide",
      "bad_name areas[0].name",
      "bad_name form.kept[0]",
      "bad_name form.other[0]",
      "bad_name areas[0].form.kept[0]",
      "bad_name areas[0].projects[0].name",
      "bad_name areas[0].projects[0].form.other[0]",
    ])
  })

  test("reserves .git for every name of the layout", () => {
    expect(places({ drafts: { folder: ".git" } })).toEqual(["bad_name drafts.folder"])
    expect(places({ trash: { folder: ".Git" } })).toEqual(["bad_name trash.folder"])
    expect(places({ form: { kept: [".git"] } })).toEqual(["bad_name form.kept[0]"])
  })

  test("refuses one name for two things at the root", () => {
    expect(places({ inbox: { folder: "DRAFTS" } })).toEqual(["same_name inbox.folder"])
    expect(places({ drafts: { folder: "agents.md" } })).toEqual(["same_name guide"])
    expect(places({ areas: [{ name: "Inbox" }] })).toEqual(["same_name areas[0].name"])
    expect(places({ areas: [{ name: "Caf\u00e9" }, { name: "cafe\u0301" }] })).toEqual(["same_name areas[1].name"])
  })

  test("takes no project whose name starts with a dot, but any other such folder", () => {
    const areas = [{ name: ".Areas", projects: [{ name: ".hidden" }, { name: ".." }, { name: ".agents" }] }]
    const { problems } = checkLayout(file({ drafts: { folder: ".drafts" }, form: { kept: [".kept"] }, areas }))
    expect(problems.map(({ kind, where, detail }) => [kind, where, detail])).toEqual(
      [0, 1, 2].map((at) => [
        "bad_name",
        `areas[0].projects[${at}].name`,
        "A folder whose name starts with a dot is no project.",
      ]),
    )
  })

  test("takes one name for an area and a kept folder", () => {
    expect(places({ form: { kept: ["Projects"] }, areas: [{ name: "Projects" }] })).toEqual([])
  })
})

describe("checkLayout forms", () => {
  test("refuses one name for two things in a project, at the level that declares it", () => {
    expect(places({ form: { kept: ["docs", "Drafts"] } })).toEqual(["bad_form form"])
    expect(places({ form: { kept: ["docs"], other: ["DOCS"] } })).toEqual(["bad_form form"])
    expect(places({ areas: [{ name: "Home", form: { other: ["agents.md"] } }] })).toEqual(["bad_form areas[0].form"])
    expect(places({ areas: [{ name: "Home", projects: [{ name: "Garden", form: { kept: [".trash"] } }] }] })).toEqual([
      "bad_form areas[0].projects[0].form",
    ])
  })

  test("leaves a collision among drafts, trash and guide to same_name", () => {
    const form = { kept: ["docs"] }
    expect(places({ trash: { folder: "Drafts" }, form })).toEqual(["same_name trash.folder"])
    expect(places({ guide: "drafts", form })).toEqual(["same_name guide"])
    expect(places({ guide: "drafts", form: { kept: ["Drafts"] } })).toEqual(["same_name guide", "bad_form form"])
  })

  test("takes the inbox's name for a folder of a project", () => {
    expect(places({ form: { kept: ["inbox"] } })).toEqual([])
  })

  test("takes the guide and a kept folder in another spelling as required", () => {
    expect(places({ form: { kept: ["Docs"], required: ["docs", "agents.md"] } })).toEqual([])
  })

  test("refuses a required name that is no kept folder", () => {
    expect(places({ form: { required: ["README.md"], other: ["README.md"] } })).toEqual(["bad_form form"])
  })

  test("holds nothing against a project that no form is given for, and what is given against the rest", () => {
    const projects = [{ name: "Garden" }, { name: "Shed", form: { other: ["notes"] } }]
    const areas = [
      { name: "Home", projects },
      { name: "Work", form: { kept: ["docs"] }, projects: [{ name: "Acme" }] },
    ]
    const [home, work] = checkLayout(file({ areas })).areas
    expect([home!.form.free, ...home!.projects.map(({ form }) => form.free)]).toEqual([true, true, false])
    expect([work!.form.free, work!.projects[0]!.form.free]).toEqual([false, false])
  })

  test("does not judge again what a free project or one without a form inherits", () => {
    const projects = [{ name: "Garden", form: "free" }, { name: "Archive" }]
    expect(places({ form: { required: ["docs"] }, areas: [{ name: "Home", projects }] })).toEqual(["bad_form form"])
  })
})

describe("checkLayout marks and forms", () => {
  test("gives each place the nearest mark and each key the nearest value", () => {
    const { areas, guide, audiences } = checkLayout(
      file({
        inbox: { folder: "inbox", audience: "shared" },
        form: { kept: ["docs"], other: ["README.md"] },
        areas: [
          {
            name: "Home",
            audience: "public",
            projects: [{ name: "Garden" }, { name: "Acme", audience: "restricted", form: { other: [] } }],
          },
        ],
      }),
    )
    expect(guide).toBe("AGENTS.md")
    expect(audiences).toEqual({ drafts: "private", inbox: "shared" })
    const inherited = { kept: ["docs"], required: [], other: ["README.md"], free: false }
    expect(areas[0]).toMatchObject({ audience: "public", form: inherited })
    expect(areas[0]!.projects).toEqual([
      { name: "Garden", audience: "public", form: inherited },
      { name: "Acme", audience: "restricted", form: { ...inherited, other: [] } },
    ])
  })

  test("judges nothing else of another version", () => {
    const changes = { version: 3, inbox: { folder: "drafts" } }
    expect(places(changes)).toEqual(["unknown_version version"])
    expect(versionProblem({ version: 1 })).toBeUndefined()
    expect(versionProblem({ version: "3" })).toBeUndefined()
    expect(versionProblem(null)).toBeUndefined()
  })
})

describe("publicProblems", () => {
  test("gives each pair of kind and area once, without place or detail", () => {
    const of = (kind: "bad_name" | "same_project", area?: string) => ({
      kind,
      ...(area === undefined ? {} : { area }),
      where: "somewhere",
      detail: "Something.",
    })
    const problems = [
      of("same_project", "Home"),
      of("bad_name"),
      of("same_project", "Home"),
      of("same_project", "Work"),
    ]
    expect(publicProblems(problems)).toEqual([
      { kind: "same_project", area: "Home" },
      { kind: "bad_name" },
      { kind: "same_project", area: "Work" },
    ])
  })
})
