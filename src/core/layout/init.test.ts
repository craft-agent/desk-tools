import { afterEach, describe, expect, test } from "bun:test"
import { chmod, lstat, mkdir, readFile, symlink, utimes, writeFile } from "node:fs/promises"
import { join } from "node:path"
import {
  layoutText,
  makeFolders,
  planFolders,
  proposeLayout,
  writeNewLayout,
  type FolderPlan,
  type InitAnswers,
} from "./init"
import { layoutFile, readyLayout, removeTemporaryFolders, temporaryFolder } from "./load.testing"

afterEach(removeTemporaryFolders)

const AREAS: InitAnswers["areas"] = [
  { name: "Projects", audience: "private" },
  { name: "Home", audience: "restricted" },
]

function proposed(root: string, areas = AREAS, inbox: InitAnswers["inbox"] = "private") {
  return proposeLayout({ root, areas, inbox })
}

async function modeOf(path: string): Promise<number> {
  return (await lstat(path)).mode & 0o777
}

/** The mode a plain `mkdir` gives under the umask the tests run with. */
async function usualMode(): Promise<number> {
  const path = join(await temporaryFolder(), "usual")
  await mkdir(path)
  return modeOf(path)
}

function pathsOf(root: string, ...names: string[]): string[] {
  return names.map((name) => join(root, name))
}

/** Makes the folders of a plan and gives those it told of. */
async function madeBy(plan: FolderPlan): Promise<string[]> {
  const made: string[] = []
  await makeFolders(plan, (path) => made.push(path))
  return made
}

describe("proposeLayout", () => {
  test("is a valid layout, with the root as it was given", async () => {
    const root = await temporaryFolder()
    const file = await layoutFile(layoutText(proposed(root, AREAS, "restricted")))
    const layout = await readyLayout(file)
    expect(layout.folders).toEqual({ drafts: "drafts", inbox: "inbox", trash: ".trash" })
    expect(layout.audiences).toEqual({ drafts: "private", inbox: "restricted" })
    expect(layout.areas.map(({ name, audience }) => [name, audience])).toEqual([
      ["Projects", "private"],
      ["Home", "restricted"],
    ])
    expect(layout.areas[0]!.form.kept).toEqual(["docs", "data", "assets"])
    expect(proposed("~/Desk").root).toBe("~/Desk")
  })

  test("leaves the audience private out and writes the keys in the documented order", () => {
    expect(layoutText(proposed("~/Desk"))).toBe(
      `${JSON.stringify(
        {
          version: 1,
          root: "~/Desk",
          drafts: { folder: "drafts" },
          inbox: { folder: "inbox" },
          trash: { folder: ".trash" },
          form: { kept: ["docs", "data", "assets"] },
          areas: [{ name: "Projects" }, { name: "Home", audience: "restricted" }],
        },
        null,
        2,
      )}\n`,
    )
  })

  test("is written in that order however the object was built", () => {
    const { areas, version, ...rest } = proposed("~/Desk", [{ name: "Home", audience: "shared" }])
    const text = layoutText({ areas, ...rest, version })
    expect(Object.keys(JSON.parse(text))).toEqual(["version", "root", "drafts", "inbox", "trash", "form", "areas"])
  })
})

describe("planFolders", () => {
  test("plans a root that is gone and everything in it, without looking", async () => {
    const root = join(await temporaryFolder(), "a", "Desk")
    expect(await planFolders(proposed(root))).toEqual({
      make: [
        { path: root, restricted: true },
        { path: join(root, "Projects"), restricted: false },
        { path: join(root, "Home"), restricted: true },
        { path: join(root, "drafts"), restricted: false },
        { path: join(root, "inbox"), restricted: false },
      ],
      blocked: [],
    })
  })

  test("puts the home directory for a leading ~", async () => {
    const home = await temporaryFolder()
    const plan = await planFolders(proposed("~/Desk", []), home)
    expect(plan.make.map(({ path }) => path)).toEqual(pathsOf(home, "Desk", "Desk/drafts", "Desk/inbox"))
  })

  test("plans only what is not there, and restricts the drafts and the inbox the file marks so", async () => {
    const root = await temporaryFolder()
    await mkdir(join(root, "Projects"))
    const layout = proposed(root, AREAS, "restricted")
    expect(await planFolders({ ...layout, drafts: { folder: "drafts", audience: "restricted" } })).toEqual({
      make: pathsOf(root, "Home", "drafts", "inbox").map((path) => ({ path, restricted: true })),
      blocked: [],
    })
  })

  test("takes a link to a folder for the root, and no other link", async () => {
    const root = await temporaryFolder()
    const link = join(await temporaryFolder(), "desk")
    await symlink(root, link)
    await symlink(await temporaryFolder(), join(root, "Projects"))
    await symlink(join(root, "gone"), join(root, "Home"))
    await writeFile(join(root, "drafts"), "")
    const plan = await planFolders(proposed(link))
    expect(plan.blocked).toEqual(pathsOf(link, "Projects", "Home", "drafts"))
    expect(plan.make.map(({ path }) => path)).toEqual(pathsOf(link, "inbox"))
  })

  test("is blocked by a root that is no folder", async () => {
    const folder = await temporaryFolder()
    const file = join(folder, "file")
    await writeFile(file, "")
    const dangling = join(folder, "dangling")
    await symlink(join(folder, "gone"), dangling)
    const toFile = join(folder, "to-file")
    await symlink(file, toFile)
    for (const root of [file, dangling, toFile, join(file, "Desk")]) {
      expect(await planFolders(proposed(root))).toEqual({ make: [], blocked: [root] })
    }
  })

  test.skipIf(process.getuid?.() === 0)("is blocked by what cannot be looked at", async () => {
    const root = await temporaryFolder()
    await chmod(root, 0o600)
    try {
      const plan = await planFolders(proposed(root, []))
      expect(plan).toEqual({ make: [], blocked: pathsOf(root, "drafts", "inbox", ".trash") })
    } finally {
      await chmod(root, 0o700)
    }
  })

  test("is blocked by what lies where a trash belongs, at the root and in the inbox", async () => {
    const root = await temporaryFolder()
    await mkdir(join(root, "inbox"))
    await writeFile(join(root, ".trash"), "")
    await symlink(await temporaryFolder(), join(root, "inbox", ".trash"))
    const plan = await planFolders(proposed(root, []))
    expect(plan.blocked).toEqual(pathsOf(root, ".trash", "inbox/.trash"))
    expect(plan.make.map(({ path }) => path)).toEqual(pathsOf(root, "drafts"))
  })

  test("never plans a trash, and takes one that is a folder", async () => {
    const root = await temporaryFolder()
    await mkdir(join(root, "inbox", ".trash"), { recursive: true })
    await mkdir(join(root, "drafts"))
    expect(await planFolders(proposed(root, []))).toEqual({ make: [], blocked: [] })
  })

  test("does not look for a trash in an inbox that is no folder", async () => {
    const root = await temporaryFolder()
    await writeFile(join(root, "inbox"), "")
    expect((await planFolders(proposed(root, []))).blocked).toEqual(pathsOf(root, "inbox"))
  })
})

describe("makeFolders", () => {
  test("closes the root and what is restricted to the account, and makes the rest as usual", async () => {
    const above = join(await temporaryFolder(), "above")
    const root = join(above, "Desk")
    const made = await madeBy(await planFolders(proposed(root)))
    expect(made).toEqual([root, ...pathsOf(root, "Projects", "Home", "drafts", "inbox")])
    const usual = await usualMode()
    expect(await modeOf(above)).toBe(usual)
    expect(await modeOf(root)).toBe(0o700)
    expect(await modeOf(join(root, "Home"))).toBe(0o700)
    expect(await modeOf(join(root, "Projects"))).toBe(usual)
    expect(await modeOf(join(root, "drafts"))).toBe(usual)
  })

  test("leaves the mode and the times of what exists", async () => {
    const root = await temporaryFolder()
    const home = join(root, "Home")
    await mkdir(home)
    await chmod(home, 0o755)
    await chmod(root, 0o755)
    await utimes(home, 1000, 1000)
    await madeBy(await planFolders(proposed(root)))
    expect(await modeOf(root)).toBe(0o755)
    expect(await modeOf(home)).toBe(0o755)
    expect((await lstat(home)).mtimeMs).toBe(1_000_000)
  })

  test("leaves a folder that appeared meanwhile, the root also as a link", async () => {
    const root = join(await temporaryFolder(), "Desk")
    const plan = await planFolders(proposed(root))
    const real = await temporaryFolder()
    await symlink(real, root)
    await mkdir(join(root, "Home"))
    await chmod(join(root, "Home"), 0o755)
    expect(await madeBy(plan)).toEqual(pathsOf(root, "Projects", "drafts", "inbox"))
    expect(await modeOf(join(real, "Home"))).toBe(0o755)
  })

  test("refuses anything else that appeared in a place, and names it", async () => {
    const root = await temporaryFolder()
    const plan = await planFolders(proposed(root))
    await symlink(await temporaryFolder(), join(root, "Home"))
    const made: string[] = []
    await expect(makeFolders(plan, (path) => made.push(path))).rejects.toMatchObject({
      code: "stale",
      message: expect.stringContaining(join(root, "Home")),
    })
    expect(made).toEqual(pathsOf(root, "Projects"))
  })

  test("stops when the call is cancelled, having told of what it made", async () => {
    const root = await temporaryFolder()
    const plan = await planFolders(proposed(root))
    const controller = new AbortController()
    const made: string[] = []
    const making = makeFolders(
      plan,
      (path) => {
        made.push(path)
        controller.abort()
      },
      controller.signal,
    )
    await expect(making).rejects.toMatchObject({ name: "AbortError" })
    expect(made).toEqual(pathsOf(root, "Projects"))
  })
})

describe("writeNewLayout", () => {
  test("makes a file and folders that only the account may open", async () => {
    const folder = await temporaryFolder()
    const file = join(folder, "config", "tools", "layout.json")
    await writeNewLayout(file, "text\n")
    expect(await readFile(file, "utf8")).toBe("text\n")
    expect(await modeOf(file)).toBe(0o600)
    expect(await modeOf(join(folder, "config"))).toBe(0o700)
  })

  test("never replaces a file", async () => {
    const file = join(await temporaryFolder(), "layout.json")
    await writeFile(file, "kept")
    await expect(writeNewLayout(file, "new")).rejects.toMatchObject({ code: "stale" })
    expect(await readFile(file, "utf8")).toBe("kept")
  })

  test("never follows a link", async () => {
    const folder = await temporaryFolder()
    const target = join(folder, "target")
    await writeFile(target, "kept")
    for (const [name, to] of [
      ["linked", target],
      ["dangling", join(folder, "gone")],
    ] as const) {
      await symlink(to, join(folder, name))
      await expect(writeNewLayout(join(folder, name), "new")).rejects.toMatchObject({ code: "stale" })
    }
    expect(await readFile(target, "utf8")).toBe("kept")
    await expect(lstat(join(folder, "gone"))).rejects.toMatchObject({ code: "ENOENT" })
  })
})
