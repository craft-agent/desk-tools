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
claude plugin marketplace add craft-agent/plugins
claude plugin install desk-tools@craft-agent

# Codex
codex plugin marketplace add craft-agent/plugins
codex plugin add desk-tools@craft-agent

# Grok Build
grok plugin install craft-agent/desk-tools@v<version> --trust

# Antigravity
agy plugin install https://github.com/craft-agent/desk-tools/tree/v<version>

# Hermes Agent installs a commit: <sha> is the one the release tag names
gh api repos/craft-agent/desk-tools/commits/v<version> --jq .sha
hermes plugins install craft-agent/desk-tools --ref <sha>
hermes plugins enable desk-tools
```

[`docs/install.md`](docs/install.md) covers OpenCode V1, pinning Claude Code
and Codex to a release, any other MCP host, and what each harness needs to
know after installing.

The tools do nothing until a layout file says where your desk is. This command
asks a few questions and [makes one](docs/layout.md#making-one):

```sh
npx -y -p @craftsamo/desk-tools desk-tools-cli init
```

## Tools and skills

A desk is one folder tree on a person's machine that several agents share. One
layout file describes it for every harness. Each toolset comes with a skill that
tells an agent how to use its tools.

- **Work** (`work`, on by default): shows how the desk is laid out, lists the
  drafts and the inbox and looks inside them, and opens the folder of a job
  together with the instructions that hold there. A second skill teaches how to
  write those.
- **Filing** (`filing`, on by default): moves what is worth keeping out of
  drafts into a project's kept folders, and what came into the inbox to the
  draft of its job or into a project. A second skill goes through all that has
  piled up together with you.
- **Trash** (`trash`, on by default): moves drafts and incoming files into a
  trash on the desk, lists what lies there, and brings it back. A person
  [empties it](docs/tools.md#emptying-the-trash) with a command in a terminal.
- **Projects** (`projects`, off by default): lists the projects with what is
  [recorded](docs/records.md) of them, finds one by any name it goes by or by a
  repository, says where the clones of its repositories lie, makes a new one
  with its folders and its record, and changes that record. It keeps
  [links to the clones](docs/tools.md#keeping-the-links-in-order) in each
  project's folder, with a tool, with a command and, if wanted, every ten
  minutes by itself.
- **People** (`people`, off by default): finds out who a name or a handle from
  a message means, by what is [recorded](docs/people.md) of the people a person
  works with, records a person, changes that record, and lets it go and brings
  it back.
- **Grants** (`grants`, off by default): delegates bounded writes for jobs
  where no person can answer.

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
| [Records](docs/records.md)         | the files that give a project further names, with every key they take         |
| [People](docs/people.md)           | the files that say who a person is, with every key they take                  |
| [Settings](docs/settings.md)       | the settings, their flags and variables, and where each harness reads them    |
| [Permissions](docs/permissions.md) | which calls each harness asks about, and grants for writes no one can approve |
| [Development](docs/development.md) | adding a tool, declaring its options, and the repository's layout             |
| [Conventions](docs/conventions.md) | how the tools are named and how they behave                                   |
| [Releasing](RELEASING.md)          | how a release is made                                                         |
| [Contributing](CONTRIBUTING.md)    | how to propose a change and get it merged                                     |

## License

[AGPL-3.0 with Commons Clause](LICENSE)
