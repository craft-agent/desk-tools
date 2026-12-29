import { afterEach, describe, expect, test } from "bun:test"
import { chmod, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { inputJsonSchema, invoke, outputJsonSchema, type ToolOptions } from "../tool"
import { refusal } from "./desk.testing"
import { deskOf, INIT_COMMAND, removeTemporaryFolders, temporaryFolder } from "./load.testing"
import { layoutReadTool } from "./read"

const tool = layoutReadTool(INIT_COMMAND)

const DESK_FORM = { kept: ["docs"], required: ["docs"], other: ["README.md"] }
const PLANS = { kept: ["plans"], required: [], other: ["README.md"] }

afterEach(removeTemporaryFolders)

/**
 * A guide at the root, in the areas `Projects` (a file) and `Vault` (a link to
 * nothing), none in `Home`; in projects a link to nothing, a folder of the
 * guide's name, a file and a link to a hidden project's guide.
 */
async function fullDesk() {
  const areas = [
    {
      name: "Projects",
      projects: [
        { name: "Acme", audience: "public" },
        { name: "Ledger", audience: "restricted" },
      ],
    },
    {
      name: "Home",
      audience: "shared",
      form: { kept: ["plans"], required: [] },
      projects: [
        { name: "Archive", form: "free" },
        { name: "Garden", form: { kept: ["plans"] } },
      ],
    },
    { name: "Vault", audience: "restricted" },
    { name: "Cellar", audience: "restricted" },
  ]
  const folders = [
    "Projects/Acme",
    "Projects/Ledger",
    "Projects/Plain/AGENTS.md",
    "Home/Archive",
    "Home/Garden",
    "Vault/Key",
    "Vault/Map",
    "Cellar/Jar",
  ]
  const { root, file } = await deskOf(areas, folders, {
    form: DESK_FORM,
    inbox: { folder: "inbox", audience: "restricted" },
  })
  for (const guide of ["AGENTS.md", "Projects/AGENTS.md", "Projects/Ledger/AGENTS.md", "Home/Garden/AGENTS.md"]) {
    await writeFile(join(root, guide), "Do the work.\n")
  }
  await symlink(join(root, "Projects", "Ledger", "AGENTS.md"), join(root, "Home", "Archive", "AGENTS.md"))
  await symlink(join(root, "nowhere"), join(root, "Projects", "Acme", "AGENTS.md"))
  await symlink(join(root, "nowhere"), join(root, "Vault", "AGENTS.md"))
  return { root, file }
}

function view(file: string, options: ToolOptions = {}, args: Record<string, unknown> = {}) {
  const ctx = { cwd: "/", options: { layout_file: file, open_places: ["Vault/Key"], ...options } }
  return invoke(tool, { method: "view", ...args }, ctx)
}

const ACME = { path: "Projects/Acme", audience: "public", guide: "refused" }
const KEY = { path: "Vault/Key", audience: "restricted", guide: "none" }
const PROJECTS = { name: "Projects", audience: "private", guide: "there", form: DESK_FORM }
const VAULT = { name: "Vault", audience: "restricted", guide: "refused", form: DESK_FORM }

function head(root: string) {
  return {
    root,
    guide_file: "AGENTS.md",
    guide: "there",
    drafts: { folder: "drafts", audience: "private" },
    inbox: { folder: "inbox", audience: "restricted" },
    trash: { folder: ".trash" },
  }
}

/** An area with no mark, no form and no guide, but for its projects. */
function bare(name: string) {
  return { name, audience: "private", guide: "none", form: { kept: [], required: [], other: [] } }
}

describe("desk_layout_read", () => {
  test("shows the desk as the layout says it and as it lies on the disk", async () => {
    const { root, file } = await fullDesk()
    expect(await view(file)).toStrictEqual({
      ...head(root),
      areas: [
        { ...PROJECTS, projects: [ACME, { path: "Projects/Plain", audience: "private", guide: "refused" }] },
        {
          name: "Home",
          audience: "shared",
          guide: "none",
          form: PLANS,
          projects: [
            { path: "Home/Archive", audience: "shared", guide: "refused", form: { ...PLANS, free: true } },
            { path: "Home/Garden", audience: "shared", guide: "there" },
          ],
        },
        { ...VAULT, projects: [KEY] },
      ],
      left_out: ["Projects", "Vault", "Cellar", "inbox"],
    })
  })

  test("gives a form beside a project that declares one unlike its area's", async () => {
    const layout = [{ name: "Home", projects: [{ name: "Garden", form: { other: ["notes"] } }] }]
    const { file } = await deskOf(layout, ["Home/Garden"])
    const { areas } = await view(file, { open_places: [] })
    const form = { kept: [], required: [], other: ["notes"], free: false }
    const garden = { path: "Home/Garden", audience: "private", guide: "none", form }
    expect(areas).toStrictEqual([{ ...bare("Home"), projects: [garden] }])
  })

  test("shows one project, by its name or its path, with its area and no word of what is left out", async () => {
    const { root, file } = await fullDesk()
    for (const [project, area] of [
      ["acme", { ...PROJECTS, projects: [ACME] }],
      ["Projects/Acme", { ...PROJECTS, projects: [ACME] }],
      ["Key", { ...VAULT, projects: [KEY] }],
    ] as const) {
      expect(await view(file, {}, { project })).toStrictEqual({ ...head(root), areas: [area] })
    }
  })

  test("answers for a hidden project as for one that nobody has, and lists an ambiguous one", async () => {
    const areas = [{ name: "Work", projects: [{ name: "Secret", audience: "restricted" }] }, { name: "Home" }]
    const { file } = await deskOf(areas, ["Work/Secret", "Work/Acme", "Home/Acme"])
    for (const project of ["Secret", "Nobody"]) {
      expect(await refusal(view(file, { open_places: [] }, { project }))).toEqual({
        code: "not_found",
        message: `There is no project "${project}" that this caller may see.`,
        details: { reason: "unknown_project", projects: ["Work/Acme", "Home/Acme"], projects_total: 2 },
      })
    }
    expect(await refusal(view(file, { open_places: [] }, { project: "Acme" }))).toEqual({
      code: "invalid_argument",
      message: '"Acme" is the name of several projects: Work/Acme, Home/Acme. Give one of these paths.',
      details: { reason: "ambiguous", projects: ["Work/Acme", "Home/Acme"] },
    })
  })

  test.skipIf(process.getuid?.() === 0)("says that an area cannot be listed", async () => {
    const { root, file } = await deskOf([{ name: "Home" }], ["Home/Garden"])
    await chmod(join(root, "Home"), 0o000)
    try {
      const { areas } = await view(file, { open_places: [] })
      expect(areas).toStrictEqual([{ ...bare("Home"), guide: "unreadable", projects: [], unreadable: true }])
    } finally {
      await chmod(join(root, "Home"), 0o700)
    }
  })

  test("refuses an unknown argument and another method", async () => {
    const { file } = await deskOf([])
    for (const args of [{ name: "Acme" }, { method: "list" }]) {
      expect((await refusal(view(file, { open_places: [] }, args))).code).toBe("invalid_argument")
    }
  })

  test("refuses the call for a wrong setting before it looks for a project", async () => {
    const { file } = await deskOf([])
    const told = await refusal(view(file, { open_places: [], clearance: "all" }, { project: "Acme" }))
    expect(told).toEqual({
      code: "invalid_argument",
      message: 'The setting clearance is "all", which is none of public, shared, private and restricted.',
      details: undefined,
    })
  })

  test("names the command it was given when the layout is missing", async () => {
    const file = join(await temporaryFolder(), "layout.json")
    const told = await refusal(view(file, { open_places: [] }))
    expect(told.code).toBe("layout_error")
    expect(told.message).toContain(`\`demo-cli init --layout-file ${file}\``)
  })

  test("is a read tool that describes every field it takes and gives", () => {
    expect([tool.id, tool.title, tool.toolset, tool.class]).toEqual([
      "desk_layout_read",
      "Show the desk",
      "work",
      "read",
    ])
    const undescribed: string[] = []
    const walk = (schema: any, path: string) => {
      for (const [key, property] of Object.entries<any>(schema.properties ?? {})) {
        if (!property.description) undescribed.push(`${path}${key}`)
        walk(property, `${path}${key}.`)
      }
      if (schema.items) walk(schema.items, path)
    }
    walk(inputJsonSchema(tool), "input.")
    walk(outputJsonSchema(tool), "output.")
    expect(undescribed).toEqual([])
  })

  test("shows an area that is not there yet", async () => {
    const { file } = await deskOf([{ name: "Later" }])
    const { areas, guide } = await view(file, { open_places: [] })
    expect(guide).toBe("none")
    expect(areas).toStrictEqual([{ ...bare("Later"), projects: [] }])
  })
})
