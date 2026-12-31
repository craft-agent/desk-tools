# AGENTS

desk-tools is a set of tools for coding agents, implemented once and
delivered to several harnesses (OpenCode, Claude Code, Codex, Grok Build,
Antigravity, Hermes Agent) from this repository. Releases are GitHub Releases
tagged `v<version>`; consumers pin a tag or the same npm version.

## Layout

- `src/project.ts` — the package's identity: name, tool ID prefix, setting
  prefix and toolsets. The Hermes plugin's counterpart is `project.py` in its
  package.
- `src/core/` — the tool contract and the tools. Each tool is a spec with a
  Zod v4 argument schema, an output schema, a toolset and a write class;
  `execute` gets a `ToolContext`.
- `src/<entry>/` — one thin entry point per delivery, which turns the specs
  into that harness's tools: `src/opencode/` (native plugin), `src/mcp/` (the
  stdio MCP server the other plugins bundle), and `src/cli/`, the command line
  the Hermes plugin (Python, in `src/hermes/`) calls.
- `docs/conventions.md` — the rules every tool follows.
- `docs/development.md` — how a tool is added, step by step.
- Tests sit beside the code they test (`*.test.ts`, `bun test`).

## Rules

- **Every tool follows [`docs/conventions.md`](docs/conventions.md).** A
  change to a convention changes that file first, with its reason.
- **`src/core/` knows no harness, no caller and no project.** No harness,
  product or machine names, paths or session conventions in code,
  descriptions or messages; the project's names reach it only through the
  entry points. The list of what harnesses take for instructions, in
  `src/core/items/instructions.ts`, is the one exception. It uses `node:*`
  modules only, never a runtime's own globals, so it runs on Node and Bun.

- **No tool loses a file.** Nothing is overwritten, copied across volumes or
  deleted: a discard is a move into a trash, a replaced file goes there first,
  and only the command `trash empty`, which a person runs, deletes. The links to
  clones, which are derived, are the one thing that a tool takes away, and never
  by a bare `unlink`. Every move
  goes through the one implementation of "Moves" in the conventions, since a
  bare `rename` replaces a file without a word and a bare `unlink` can take a
  newer one.
- **Reach is decided for every path of a call before anything at any of them is
  looked at**, the way back in a trash's record included. A project that the
  caller may not see gets the answer of one that nobody has, word for word: no
  name, no count, no size and no error that differs, `layout_error` included.
  A result says only where something was left out: the area, the inbox or the
  drafts at the root.
- **A mark belongs to a folder, not to a spelling.** A project is known by its
  device and number, since `Acme` and `ACME` can be one folder.
- **No item reaches a wider audience unless the call names it.** What has no
  mark is `private`, never a wider one.
- **The layout is never guessed and never written by a tool.** A missing or
  broken one is `layout_error`, and no default root, area or folder stands in.
- **Every move gives `*` as its target and is administrative**, so no answer to
  it is stored where that can be helped. What a person has to know is an
  argument, since an MCP client shows nothing else, and a call whose list does
  not fit the prompt is refused, never cut.
- **A guide's text is returned from three places alone**: the root, an area and
  a project, and through a link only as "Guides" allows. Every other file
  harnesses take for instructions is marked and stays data.
- **Nothing of a person's record leaves the `people` tools**, neither in a
  result, a message or an error, nor through the trash.
- **No rule of a consumer becomes a default**: no number of days, no role and
  no folder's name in code, descriptions, tests or skills. Examples and tests
  use invented names, never those of a real desk, since this repository is
  public. The folder names that `init` proposes are the one exception, since
  they stand in the layout it writes, where the person sees and changes them.
- **Tool IDs are a public interface.** Permission rules and skills key on them
  (`<prefix>_<domain>_<verb>`); renaming one is a breaking change.
- **A tool's write class is its contract with the harness.** The class sets
  the annotations every entry point publishes, so it must be the strictest
  class the tool's arguments can reach. `read_only` registers no write tool;
  annotations are hints, never the boundary.
- **Every program a tool runs goes through one runner**, which fixes a
  non-interactive environment and maps failures to error codes.
- **Every commit stays small.** The pre-commit hook rejects a commit over 500
  reviewable changed lines; split the change instead of raising the limit.

## Commands

- `pnpm test`, `pnpm run typecheck`, `pnpm run format`, `pnpm run format:check`
- Single file: `bun test <path>`
- `pnpm run build && pnpm run smoke`, `pnpm run manifests:check`
- Hermes plugin (Python): `python -m unittest discover -s src/hermes/tests`
