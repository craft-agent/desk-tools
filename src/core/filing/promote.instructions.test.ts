import { afterEach, describe, expect, test } from "bun:test"
import { removeTemporaryFolders } from "../layout/load.testing"
import { DRAFTS, namesIn, put, writesDesk } from "../writes/writes.testing"
import { DOCS, keep, refusedKeep } from "./promote.testing"

afterEach(removeTemporaryFolders)

const JOB = `${DRAFTS}/job`

/** What a promotion of one item is told harnesses would take for instructions, by paths below `docs`. */
async function takenFor(held: string, from: string, to: string): Promise<string[]> {
  const { root, file } = await writesDesk()
  await put(root, `${JOB}/${held}`)
  const item = { from: `${JOB}/${from}`, to: `${DOCS}/${to}` }
  try {
    await keep(file, [item])
  } catch (error) {
    const { details } = error as { details: { reason: string; files: string[] } }
    expect(details.reason).toBe("instruction_files")
    expect(await namesIn(root, "Projects/Acme")).toEqual(["drafts"])
    await keep(file, [{ ...item, instruction_files: true }])
    return details.files.map((path) => path.slice(`${DOCS}/`.length))
  }
  return []
}

describe("what harnesses take for instructions", () => {
  test.each([
    ["by the item's name", "AGENTS.md", "AGENTS.md", "AGENTS.md", ["AGENTS.md"]],
    ["by what lies in it", "kit/sub/CLAUDE.md", "kit", "kit", ["kit/sub/CLAUDE.md"]],
    ["by a folder on the way", "a.md", "a.md", ".claude/a.md", [".claude/a.md"]],
    ["by the name it gets", "notes.txt", "notes.txt", "AGENTS.md", ["AGENTS.md"]],
    ["by the name a folder gets", "notes/a.md", "notes", ".claude", [".claude"]],
    ["by what a new name makes of its own", "kit/instructions/a.md", "kit", ".github", [".github/instructions"]],
    ["by the folder it comes to lie in", "mcp.json", "mcp.json", ".vscode/mcp.json", [".vscode/mcp.json"]],
    ["no longer by the item's old name", "AGENTS.md", "AGENTS.md", "notes.md", []],
    ["no longer by a folder's old name", ".claude/a.md", ".claude", "notes", []],
    ["no longer by what an old name made of its own", ".github/instructions/a.md", ".github", "github", []],
    ["still by what it holds, whatever its name", ".claude/AGENTS.md", ".claude", "notes", ["notes/AGENTS.md"]],
  ])("is told %s", async (_, held, from, to, files) => {
    expect(await takenFor(held, from, to)).toEqual(files)
  })

  test("is refused with the files by their paths from the desk's root", async () => {
    const { root, file } = await writesDesk()
    await put(root, `${JOB}/kit/AGENTS.md`)
    const error = await refusedKeep(file, [{ from: `${JOB}/kit`, to: `${DOCS}/kit` }])
    expect(error.message).toBe(
      `"${JOB}/kit" holds files that harnesses take for instructions: "${DOCS}/kit/AGENTS.md". Tell the person, and say instruction_files: true.`,
    )
  })
})
