/**
 * What harnesses load by themselves from a folder, or take for settings that
 * can start a program, each group with the documentation it comes from. This is
 * the one module of `src/core/` that names products: whether a harness takes a
 * file for instructions is a fact about that harness, which no setting of this
 * package can say, and whoever made or sent the file wrote them. Some harnesses
 * let a setting give such a file another name; no fixed list covers those.
 */
import { nameKey } from "../layout/names"
import type { ItemKind } from "./kind"

/** Files, and links, of these names in lower case. */
const FILE_NAMES: ReadonlySet<string> = new Set([
  // https://github.com/openai/codex/blob/cfbdbdcc4a6308425c91e70d30fca332f1bdd530/codex-rs/core/src/agents_md.rs
  "agents.md",
  "agents.override.md",
  // https://docs.devin.ai/cli/extensibility/rules
  "agents.local.md",
  "agent.md",
  // https://code.claude.com/docs/en/memory
  "claude.md",
  "claude.local.md",
  // https://geminicli.com/docs/cli/gemini-md/
  "gemini.md",
  // https://qwenlm.github.io/qwen-code-docs/en/users/features/memory
  "qwen.md",
  "qwen.local.md",
  // https://docs.warp.dev/agents/capabilities/rules
  "warp.md",
  // https://github.com/NousResearch/hermes-agent/blob/1b8559415cba86e7af63a2428cb7c6728dc85760/agent/prompt_builder.py
  "hermes.md",
  ".hermes.md",
  // https://agentskills.io/specification
  "skill.md",
  // https://cursor.com/docs/rules.md
  ".cursorrules",
  // https://zed.dev/docs/ai/instructions
  ".windsurfrules",
  ".rules",
  // https://docs.cline.bot/customization/cline-rules
  ".clinerules",
  // https://docs.roocode.com/features/custom-instructions
  ".roorules",
  ".roomodes",
  // https://kilo.ai/docs/llms.txt
  ".kilocodemodes",
  // https://goose-docs.ai/docs/guides/context-engineering/using-goosehints
  ".goosehints",
  // https://docs.augmentcode.com/cli/rules
  ".augment-guidelines",
  // https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-custom-instructions
  "copilot-instructions.md",
  // https://code.claude.com/docs/en/mcp
  ".mcp.json",
  // https://opencode.ai/docs/plugins
  "opencode.json",
  "opencode.jsonc",
  // https://github.com/Kilo-Org/kilocode/blob/main/packages/kilo-docs/pages/v2/config.md
  "kilo.json",
  "kilo.jsonc",
  // https://aider.chat/docs/config/aider_conf.html
  ".aider.conf.yml",
])

/** How the name of a file of rules starts, in lower case. */
const FILE_STARTS = [
  // https://docs.cline.bot/customization/cline-rules
  ".clinerules-",
  // https://docs.roocode.com/features/custom-instructions
  ".roorules-",
  // https://kilo.ai/docs/llms.txt
  ".kilocoderules-",
] as const

/** https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-custom-instructions */
const FILE_END = ".instructions.md"

/** Folders, and links, of these names in lower case. */
const FOLDER_NAMES: ReadonlySet<string> = new Set([
  // https://antigravity.google/docs/customization-discovery
  ".agents",
  ".agent",
  "_agents",
  "_agent",
  // https://code.claude.com/docs/en/claude-directory
  ".claude",
  ".claude-plugin",
  // https://developers.openai.com/codex/hooks
  ".codex",
  ".codex-plugin",
  // https://opencode.ai/docs/plugins
  ".opencode",
  // https://geminicli.com/docs/cli/gemini-md/
  ".gemini",
  // https://docs.x.ai/build/features/hooks
  ".grok",
  // https://github.com/NousResearch/hermes-agent/blob/1b8559415cba86e7af63a2428cb7c6728dc85760/agent/prompt_builder.py
  ".hermes",
  // https://cursor.com/docs/hooks
  ".cursor",
  // https://docs.devin.ai/cli/extensibility/rules
  ".devin",
  ".windsurf",
  // https://docs.cline.bot/customization/cline-rules
  ".cline",
  ".clinerules",
  // https://docs.roocode.com/features/custom-instructions
  ".roo",
  // https://kilo.ai/docs/llms.txt
  ".kilo",
  ".kilocode",
  // https://ampcode.com/docs/customize/plugins
  ".amp",
  // https://docs.continue.dev/customize/deep-dives/mcp
  ".continue",
  // https://kiro.dev/docs/configuration
  ".kiro",
  // https://junie.jetbrains.com/docs/junie-cli-configuration.html
  ".junie",
  // https://goose-docs.ai/docs/guides/context-engineering/using-goosehints
  ".goose",
  // https://qwenlm.github.io/qwen-code-docs/en/users/features/hooks
  ".qwen",
  // https://docs.factory.com/harness/hooks
  ".factory",
  // https://docs.augmentcode.com/cli/hooks
  ".augment",
  // https://docs.warp.dev/agents/capabilities/mcp
  ".warp",
])

type Listed = { files: ReadonlySet<string>; folders: ReadonlySet<string> }

/** https://antigravity.google/docs/customization-discovery */
const IN_AGENTS: Listed = {
  files: new Set(
    ["hooks", "mcp_config", "agents", "plugins", "rules", "skills", "workflows"].map((name) => `${name}.json`),
  ),
  folders: new Set(["agents", "plugins", "rules", "skills", "workflows"]),
}

/** What counts directly in a folder of this name, also where the folder itself does not. */
const IN_FOLDER: ReadonlyMap<string, Listed> = new Map([
  // A desk can call its drafts' folder like that.
  ...[".agents", ".agent", "_agents", "_agent"].map((name): [string, Listed] => [name, IN_AGENTS]),
  // https://docs.github.com/en/copilot/reference/hooks-reference
  [
    ".github",
    {
      files: new Set(["mcp.json"]),
      folders: new Set(["instructions", "prompts", "agents", "skills", "hooks", "copilot"]),
    },
  ],
  // https://code.visualstudio.com/docs/agent-customization/hooks
  [".vscode", { files: new Set(["mcp.json"]), folders: new Set<string>() }],
])

/** What git keeps a repository in, whose hooks it runs: https://git-scm.com/docs/githooks */
const GIT_NAME = ".git"

function isListedFile(name: string, parent: string): boolean {
  return (
    FILE_NAMES.has(name) ||
    name.endsWith(FILE_END) ||
    FILE_STARTS.some((start) => name.startsWith(start)) ||
    (IN_FOLDER.get(nameKey(parent))?.files.has(name) ?? false)
  )
}

function isListedFolder(name: string, parent: string): boolean {
  return FOLDER_NAMES.has(name) || (IN_FOLDER.get(nameKey(parent))?.folders.has(name) ?? false)
}

/**
 * Whether what lies under `name` in a folder named `parent` is something
 * harnesses take for instructions or settings. A link counts as a file and as a
 * folder, since it is never followed.
 */
export function isInstructions(name: string, parent: string, kind: ItemKind): boolean {
  const key = nameKey(name)
  if (key === GIT_NAME) return true
  if (kind === "file") return isListedFile(key, parent)
  if (kind === "folder") return isListedFolder(key, parent)
  return kind === "link" && (isListedFile(key, parent) || isListedFolder(key, parent))
}
