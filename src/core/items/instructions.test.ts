import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, readFile, stat, symlink, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { foldsCase, makeFolders, removeTemporaryFolders, temporaryFolder } from "../layout/load.testing"
import { isInstructions } from "./instructions"
import type { ItemKind } from "./kind"
import { measure, READ_LIMITS, walkBudget } from "./walk"

afterEach(removeTemporaryFolders)

const FOLDS_CASE = await foldsCase(await temporaryFolder())
await removeTemporaryFolders()

const takes = (kind: ItemKind, names: string[], parent = "notes") =>
  names.filter((name) => isInstructions(name, parent, kind))

const FILES = [
  ...["AGENTS.md", "agents.override.md", "AGENTS.local.md", "Agent.md", "CLAUDE.md", "claude.local.md"],
  ...["GEMINI.md", "QWEN.md", "qwen.local.md", "WARP.md", "HERMES.md", ".hermes.md", "SKILL.md"],
  ...[".cursorrules", ".windsurfrules", ".rules", ".clinerules", ".roorules", ".roomodes", ".kilocodemodes"],
  ...[".goosehints", ".augment-guidelines", "copilot-instructions.md", ".mcp.json", "opencode.json"],
  ...["opencode.jsonc", "kilo.json", "kilo.jsonc", ".aider.conf.yml"],
  ...[".clinerules-code", ".roorules-ask", ".kilocoderules-docs", "python.instructions.md"],
]

const FOLDERS = [
  ...[".agents", ".agent", ".claude", ".claude-plugin", ".codex", ".codex-plugin", ".opencode", ".gemini"],
  ...[".grok", ".hermes", ".Cursor", ".devin", ".windsurf", ".cline", ".clinerules", ".roo", ".kilo"],
  ...[".kilocode", ".amp", ".continue", ".kiro", ".junie", ".goose", ".qwen", ".factory", ".augment", ".warp"],
  ...["_agents", "_agent"],
]

const FOR_AGENTS = [".agents", ".agent", "_agents", "_Agent"]

const IN_GITHUB = ["instructions", "prompts", "agents", "skills", "hooks", "copilot"]

const OTHERS = ["README.md", "DESIGN.md", "CONTEXT.md", "CONVENTIONS.md", ".env", "agents.md.bak", "mcp.json"]

describe("isInstructions", () => {
  test("takes the files of the list, in any case, and by their patterns", () => {
    expect(takes("file", FILES)).toEqual(FILES)
    expect(takes("file", [...OTHERS, ".clinerules.d", "instructions.md", ".claude"])).toEqual([])
    expect(takes("folder", ["AGENTS.md", "python.instructions.md"])).toEqual([])
  })

  test("takes the folders of the list", () => {
    expect(takes("folder", FOLDERS)).toEqual(FOLDERS)
    expect(takes("folder", ["agents", "skills", "docs", ".github", ".vscode", "workflows"])).toEqual([])
    expect(takes("file", [".claude", ".cursor"])).toEqual([])
  })

  test("takes some names only directly in .github or .vscode", () => {
    expect(takes("folder", [...IN_GITHUB, "workflows"], ".GitHub")).toEqual(IN_GITHUB)
    expect(takes("folder", IN_GITHUB, ".vscode")).toEqual([])
    for (const parent of [".github", ".VSCode"]) expect(takes("file", ["MCP.json"], parent)).toEqual(["MCP.json"])
  })

  test.each(FOR_AGENTS)("takes in %s what is read there, and nothing else", (parent) => {
    const folders = ["agents", "plugins", "rules", "skills", "workflows"]
    expect(takes("folder", [...folders, "20260401-report", "notes"], parent)).toEqual(folders)
    const files = [...folders, "hooks", "mcp_config"].map((name) => `${name}.json`)
    expect(takes("file", [...files, "report.json", "rules"], parent)).toEqual(files)
  })

  test("takes a link for either, a .git of any kind, and nothing else of another kind", () => {
    expect(takes("link", ["AGENTS.md", ".claude", "notes"])).toEqual(["AGENTS.md", ".claude"])
    for (const kind of ["file", "folder", "link", "other"] as const) expect(takes(kind, [".GIT"])).toEqual([".GIT"])
    expect(takes("other", ["AGENTS.md", ".claude"])).toEqual([])
  })

  test("takes a name that a volume which folds case takes for one of the list", () => {
    const files = ["AGENT\u017f.md", "\u017fKILL.md", ".mcp.j\u017fon"]
    expect(takes("file", files)).toEqual(files)
    expect(takes("folder", [".\u212airo"])).toEqual([".\u212airo"])
    expect(takes("link", [...files, ".\u212airo"])).toEqual([...files, ".\u212airo"])
    expect(takes("folder", ["\u017fkills"], ".github")).toEqual(["\u017fkills"])
    expect(takes("file", ["mcp.json"], ".v\u017fcode")).toEqual(["mcp.json"])
  })

  test.skipIf(!FOLDS_CASE)("takes those that the disk opens as the listed ones", async () => {
    const root = await temporaryFolder()
    await writeFile(join(root, "AGENT\u017f.md"), "rules")
    await mkdir(join(root, ".\u212airo"))
    expect(await readFile(join(root, "AGENTS.md"), "utf8")).toBe("rules")
    expect((await stat(join(root, ".kiro"))).isDirectory()).toBe(true)
    expect((await measure(root, walkBudget(READ_LIMITS)))!.instructions.total).toBe(2)
  })

  test("takes a parent of any name", () => {
    for (const parent of ["constructor", "__proto__", "toString"]) {
      expect(takes("file", ["mcp.json"], parent)).toEqual([])
      expect(takes("folder", ["skills"], parent)).toEqual([])
    }
  })
})

describe("measure on instructions", () => {
  async function put(root: string, ...paths: string[]): Promise<void> {
    for (const path of paths) {
      await mkdir(dirname(join(root, path)), { recursive: true })
      await writeFile(join(root, path), "")
    }
  }

  const instructionsOf = async (path: string) => (await measure(path, walkBudget(READ_LIMITS)))!.instructions

  test("names them at any depth, a folder of the list once and nothing in it", async () => {
    const root = await temporaryFolder()
    await put(root, "AGENTS.md", "a/b/c/Claude.MD", ".claude/CLAUDE.md", ".claude/skills/x/SKILL.md")
    await put(root, ".git/AGENTS.md", ".github/workflows/ci.yml", ".github/skills/x/SKILL.md", ".vscode/mcp.json")
    await put(root, "docs/agents/notes.md", "docs/mcp.json", "Thumbs.db/GEMINI.md")
    await makeFolders(root, "linked")
    await symlink("../docs", join(root, "linked/.cursor"))
    expect(await instructionsOf(root)).toEqual({
      total: 8,
      items: [
        ".claude",
        ".git",
        ".github/skills",
        ".vscode/mcp.json",
        "a/b/c/Claude.MD",
        "AGENTS.md",
        "linked/.cursor",
        "Thumbs.db/GEMINI.md",
      ],
    })
  })

  test("takes the item itself for one, and then nothing in it", async () => {
    const root = await temporaryFolder()
    await put(root, ".claude/CLAUDE.md", "AGENTS.md", ".github/hooks/h.json")
    for (const item of [".claude", "AGENTS.md", ".github/hooks"]) {
      expect(await instructionsOf(join(root, item))).toEqual({ total: 1, items: ["."] })
    }
    expect((await instructionsOf(join(root, ".github"))).items).toEqual(["hooks"])
  })
})
