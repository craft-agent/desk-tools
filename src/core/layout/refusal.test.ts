import { afterEach, describe, expect, test } from "bun:test"
import { symlink } from "node:fs/promises"
import { join } from "node:path"
import { isToolError, type ToolError } from "../errors"
import type { ToolOptions } from "../tool"
import {
  deskOf,
  INIT_COMMAND,
  layoutFile,
  makeFolders,
  removeTemporaryFolders,
  smallest,
  temporaryFolder,
  withAreas,
} from "./load.testing"
import { requireLayout } from "./refusal"

const HIDDEN = "Secret Prospect"

afterEach(removeTemporaryFolders)

async function refusalOf(file: string): Promise<ToolError> {
  try {
    await requireLayout({ options: { layout_file: file } }, INIT_COMMAND)
  } catch (error) {
    if (isToolError(error)) return error
    throw error
  }
  throw new Error("Expected a refusal")
}

async function fileOfAreas(areas: unknown[], ...folders: string[]): Promise<string> {
  return (await deskOf(areas, folders)).file
}

function projectsArea(...projects: unknown[]) {
  return { name: "Projects", projects }
}

describe("requireLayout", () => {
  test("gives a ready layout", async () => {
    const file = await layoutFile(smallest(await temporaryFolder()))
    expect((await requireLayout({ options: { layout_file: file } }, INIT_COMMAND)).file).toBe(file)
  })

  test("is an internal error without an absolute path", async () => {
    const without: (ToolOptions | undefined)[] = [undefined, {}, { layout_file: "layout.json" }, { layout_file: true }]
    for (const options of without) {
      await expect(requireLayout({ options }, INIT_COMMAND)).rejects.toMatchObject({ code: "internal_error" })
    }
  })

  test("names the command that makes a missing layout", async () => {
    const file = join(await temporaryFolder(), "layout.json")
    const error = await refusalOf(file)
    expect(error.code).toBe("layout_error")
    expect(error.details).toEqual({ reason: "missing" })
    expect(error.message).toBe(
      `There is no layout at ${file}, so there is no desk to work on. A person makes one with \`demo-cli init --layout-file ${file}\`.`,
    )
  })

  test("quotes a path that a shell would not read as one word", async () => {
    const folder = await temporaryFolder()
    const file = join(folder, "it's a layout.json")
    expect((await refusalOf(file)).message).toContain(`demo-cli init --layout-file '${folder}/it'\\''s a layout.json'`)
  })

  test("says that a layout cannot be read", async () => {
    const file = await temporaryFolder()
    const error = await refusalOf(file)
    expect(error.details).toEqual({ reason: "unreadable" })
    expect(error.message).toBe(
      `The layout at ${file} cannot be read. A person sees why with \`demo-cli init --layout-file ${file} --check\`.`,
    )
  })

  test("names each kind of problem and its area once", async () => {
    const file = await fileOfAreas([projectsArea({ name: "Garden" }, { name: "Acme" })], "Projects")
    const error = await refusalOf(file)
    expect(error.details).toEqual({ reason: "invalid", problems: [{ kind: "project_folder", area: "Projects" }] })
    expect(error.message).toBe(
      `The layout at ${file} is not valid: a project it names is not there, or is no folder of its own (in Projects). ` +
        `A person sees all of it with \`demo-cli init --layout-file ${file} --check\`.`,
    )
  })

  test("joins the parts of several problems", async () => {
    const file = await layoutFile(smallest(await temporaryFolder(), { extra: 1, areas: [{ name: "Home", more: 2 }] }))
    expect((await refusalOf(file)).message).toContain(
      "is not valid: it has a key that the format does not know (in Home); it has a key that the format does not know.",
    )
  })
})

async function fileWithTwoProjectLists(): Promise<string> {
  const root = await temporaryFolder()
  await makeFolders(root, `Projects/${HIDDEN}`)
  const marked = `"projects":[{"name":"${HIDDEN}","audience":"restricted"}]`
  return layoutFile(withAreas(root, `{"name":"Projects",${marked},"projects":[{"name":"${HIDDEN}"}]}`))
}

describe("requireLayout and a project that the caller must not learn of", () => {
  test("refuses a second list of projects, which would drop a mark", async () => {
    const error = await refusalOf(await fileWithTwoProjectLists())
    expect(error.details).toEqual({ reason: "invalid", problems: [{ kind: "same_key", area: "Projects" }] })
    expect(error.message).toContain("is not valid: it gives one key twice in the same place (in Projects).")
  })

  const cases: Record<string, () => Promise<string>> = {
    "that is gone": () => fileOfAreas([projectsArea({ name: HIDDEN })], "Projects"),
    "listed twice": () => fileOfAreas([projectsArea({ name: HIDDEN }, { name: HIDDEN })], `Projects/${HIDDEN}`),
    "that is a link": async () => {
      const root = await temporaryFolder()
      await makeFolders(root, "Projects")
      await symlink(await temporaryFolder(), join(root, "Projects", HIDDEN))
      return layoutFile(smallest(root, { areas: [projectsArea({ name: HIDDEN })] }))
    },
    "with a wrong audience": () => fileOfAreas([projectsArea({ name: HIDDEN, audience: HIDDEN })]),
    "with an unknown key": () => fileOfAreas([projectsArea({ name: HIDDEN, [HIDDEN]: HIDDEN })]),
    "with a bad name": () => fileOfAreas([projectsArea({ name: `${HIDDEN}/x` })]),
    "with a form that does not hold": () =>
      fileOfAreas([projectsArea({ name: HIDDEN, form: { required: [HIDDEN] } })], `Projects/${HIDDEN}`),
    "in broken JSON": () => layoutFile(`{"version": 1, "areas": [{"name": "${HIDDEN}" "x"}]}`),
    "right after the mistake in JSON": () => layoutFile(`{"version": ${HIDDEN}}`),
    "as the root": () => layoutFile(smallest(HIDDEN)),
    "in two lists of projects": fileWithTwoProjectLists,
    "as a key given twice": () => layoutFile(withAreas("/", `{"name":"Projects","${HIDDEN}":1,"${HIDDEN}":2}`)),
    "with a dot before its name": () => fileOfAreas([projectsArea({ name: `.${HIDDEN}` })]),
  }

  for (const [name, make] of Object.entries(cases)) {
    test(`tells nothing of one ${name}`, async () => {
      const error = await refusalOf(await make())
      const told = JSON.stringify({ message: error.message, details: error.details })
      expect(told).not.toContain("Secret")
      expect(told).not.toContain("Prospect")
      expect(error.cause).toBeUndefined()
      expect(error.details?.reason).toBe("invalid")
    })
  }
})
