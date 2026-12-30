# desk-tools

Desk tools for coding agents: drafts, an inbox, a restorable trash, projects and people.

It runs in OpenCode, Claude Code, Codex, Grok Build, Antigravity, Hermes Agent
and any other MCP host, and needs [Node.js](https://nodejs.org/) 24 or later.

## Install

Install from a release, never from the default branch: only a release tag
carries the built `dist/`. In the commands below, `<version>` is a release's
version (`1.2.3`).

OpenCode takes the package in `opencode.json`:

```json
{
  "plugins": [{ "package": "@craftsamo/desk-tools@<version>" }],
  "permissions": [{ "action": "desk_*", "resource": "*", "effect": "ask" }]
}
```

The other harnesses install it as a plugin:

```sh
# Claude Code
claude plugin marketplace add craft-agent/desk-tools#v<version>
claude plugin install desk-tools@desk-tools

# Codex
codex plugin marketplace add craft-agent/desk-tools --ref v<version>
codex plugin add desk-tools@desk-tools

# Grok Build
grok plugin install craft-agent/desk-tools@v<version> --trust

# Antigravity
agy plugin install https://github.com/craft-agent/desk-tools/tree/v<version>

# Hermes Agent installs a commit: <sha> is the one the release tag names
gh api repos/craft-agent/desk-tools/commits/v<version> --jq .sha
hermes plugins install craft-agent/desk-tools --ref <sha>
hermes plugins enable desk-tools
```

[`docs/install.md`](docs/install.md) covers OpenCode V1, any other MCP host,
and what each harness needs to know after installing.

## Tools and skills

Each toolset comes with a skill that tells an agent how to use its tools.

- **Filing** (`filing`, on by default): moves what is worth keeping out of
  drafts into a project's kept folders, and what came into the inbox to the
  draft of its job or into a project. A second skill goes through all that has
  piled up together with you.
- **Trash** (`trash`, on by default): moves drafts and incoming files into a
  trash on the desk, lists what lies there, and brings it back. A person
  [empties it](docs/tools.md#emptying-the-trash) with a command in a terminal.
- **Grants** (`grants`, off by default): delegates bounded writes for jobs
  where no person can answer.

The desk tools and skills are being built, and none is released yet. A desk is
one folder tree on a person's machine that several agents share, described by a
layout file that every harness reads:

| Toolset    | What it will do                                                                                                                                     | On by default |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| `work`     | show how the desk is laid out; list the drafts and look inside one; open the folder of a job, with the instructions that hold there; list the inbox | yes           |
| `filing`   | move what is kept from a draft into its project, and an incoming file into the draft or the project it belongs to                                   | yes           |
| `trash`    | discard drafts and incoming files into a trash on the desk, list what lies there and bring it back                                                  | yes           |
| `projects` | keep a record of each project: the names it goes by, its folder and its repositories                                                                | no            |
| `people`   | keep a record of the people a person works with, and on which projects                                                                              | no            |

Every write goes through your harness's approval and names each item it moves;
[`docs/permissions.md`](docs/permissions.md) says where a harness needs a rule
to ask. Nothing is overwritten, and no tool deletes: a trash is emptied by a
command that a person runs. The layout says who may see each project: `public`,
`shared`, `private` or `restricted`. A restricted one stays closed to every
harness until its own settings open it, and no file reaches a wider audience
unless the call says so.

[`docs/tools.md`](docs/tools.md) lists every tool with what it does and its
write class.

## Documentation

| Document                           | What it covers                                                                |
| ---------------------------------- | ----------------------------------------------------------------------------- |
| [Install](docs/install.md)         | every harness's install steps and what to know after installing               |
| [Tools](docs/tools.md)             | every tool, by toolset, with what it does and its write class                 |
| [Layout](docs/layout.md)           | the file that says what the desk is, with every key it takes                  |
| [Settings](docs/settings.md)       | the settings, their flags and variables, and where each harness reads them    |
| [Permissions](docs/permissions.md) | which calls each harness asks about, and grants for writes no one can approve |
| [Development](docs/development.md) | adding a tool, declaring its options, and the repository's layout             |
| [Conventions](docs/conventions.md) | how the tools are named and how they behave                                   |
| [Releasing](RELEASING.md)          | how a release is made                                                         |
| [Contributing](CONTRIBUTING.md)    | how to propose a change and get it merged                                     |

## License

[AGPL-3.0 with Commons Clause](LICENSE)
