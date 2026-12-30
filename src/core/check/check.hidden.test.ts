import { afterEach, describe, expect, test } from "bun:test"
import { symlink } from "node:fs/promises"
import { join } from "node:path"
import { refusal } from "../layout/desk.testing"
import { deskOf, removeTemporaryFolders } from "../layout/load.testing"
import { check, FORM, placeOf, writeFiles } from "./check.testing"

afterEach(removeTemporaryFolders)

const PASSAGE = "Run the whole test suite twice before you hand anything to review."

/**
 * A desk with a project in view and, where asked for, a restricted one with
 * things to put right; `closed` is another that is there either way.
 */
async function desk({ secret, closed = false }: { secret: boolean; closed?: boolean }) {
  const hidden = [...(secret ? ["Secret"] : []), ...(closed ? ["Vault"] : [])]
  const projects = hidden.map((name) => ({ name, audience: "restricted" }))
  const folders = ["Projects/Acme/docs", ...hidden.map((name) => `Projects/${name}/scratch`)]
  const { root, file } = await deskOf([{ name: "Projects", projects }], folders, { form: FORM })
  await writeFiles(root, {
    "AGENTS.md": "Keep Secret to yourself.\nSee `Projects/Secret/gone.md` and `Projects/Secret/AGENTS.md`.\n",
    "Projects/AGENTS.md": "Ask before you open `Secret/notes.md` or [the other](Secret/other.md).\n",
    "Projects/Acme/AGENTS.md": `${PASSAGE}\nSee \`../Secret/gone.md\`.\n`,
  })
  if (secret) await writeFiles(root, { "Projects/Secret/AGENTS.md": `${PASSAGE}\nSee \`docs/gone.md\`.\n` })
  return { root, file }
}

async function without(file: string) {
  const { root: _root, left_out, ...rest } = await check(file)
  return { rest, left_out }
}

describe("the check beside a hidden project", () => {
  test("is the same, word for word, where the project is not there", async () => {
    const there = await without((await desk({ secret: true, closed: true })).file)
    const not = await without((await desk({ secret: false, closed: true })).file)
    expect(there).toStrictEqual(not)
    expect(there).toMatchObject({ rest: { places: [], projects_total: 1 }, left_out: ["Projects"] })
  })

  test("differs only in what left_out says where nothing else of the area is closed", async () => {
    const there = await without((await desk({ secret: true })).file)
    const not = await without((await desk({ secret: false })).file)
    expect(there).toMatchObject({ rest: { places: [], projects_in_order: 1 }, left_out: ["Projects"] })
    // Nothing is left out here, so a name that no project has is said to be not there.
    expect(not.left_out).toEqual([])
    expect(not.rest.places.map(({ path }: { path: string }) => path)).toEqual([".", "Projects", "Projects/Acme"])
  })

  test("follows a project in view by its spelling alone where the area has something closed", async () => {
    const { root, file } = await desk({ secret: true })
    await writeFiles(root, { "Projects/AGENTS.md": "[a](Acme/gone.md) and [b](ACME/gone.md)\n" })
    const missing = { kind: "missing_path", line: 1, text: "Acme/gone.md" }
    expect(placeOf(await check(file), "Projects").guide_findings).toEqual([missing])
  })

  test("lists no area with something closed for a name with a space", async () => {
    const answered = async (secret: boolean) => {
      // Vault is closed on both desks, so that left_out is the same on them.
      const projects = [...(secret ? ["AGENTS.md x"] : []), "Vault"].map((name) => ({ name, audience: "restricted" }))
      const folders = ["Projects/Acme", ...projects.map(({ name }) => `Projects/${name}`)]
      const { root, file } = await deskOf([{ name: "Projects", projects }], folders)
      await writeFiles(root, { "AGENTS.md": "Keep `Projects/AGENTS.md x` in mind.\n" })
      return without(file)
    }
    const there = await answered(true)
    expect(there).toStrictEqual(await answered(false))
    expect(there.rest.places).toEqual([])
  })

  test("takes a way through a link to it for unknown", async () => {
    const { root, file } = await desk({ secret: true })
    await symlink(join(root, "Projects", "Secret"), join(root, "Projects", "Acme", "docs", "there"))
    await writeFiles(root, { "Projects/Acme/AGENTS.md": "See `docs/there/gone.md` and `docs/there/scratch/x`.\n" })
    expect(placeOf(await check(file), "Projects/Acme")).toBeUndefined()
  })

  test("answers for it as for a project that nobody has", async () => {
    const { file } = await desk({ secret: true })
    const [hidden, nobody] = await Promise.all(["Secret", "Nobody"].map((project) => refusal(check(file, { project }))))
    expect(hidden).toEqual({ ...nobody!, message: nobody!.message.replace("Nobody", "Secret") })
    expect(hidden!.code).toBe("not_found")
  })

  test("looks at it where the caller may see it", async () => {
    const { file } = await desk({ secret: true })
    const result = await check(file, {}, { clearance: "restricted" })
    expect(placeOf(result, "Projects/Secret")).toMatchObject({ unknown: ["scratch"] })
    const named = { kind: "restricted_name", line: 1, text: "Projects/Secret" }
    expect(placeOf(result, ".").guide_findings).toContainEqual(named)
  })
})
