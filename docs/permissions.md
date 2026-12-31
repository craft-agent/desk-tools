# Permissions

Which calls each harness asks a person about, and how a job no one watches
runs its writes under a grant.

## Reads and writes

Every read tool is named `<prefix>_<domain>_read`. Reads can run unasked;
writes are confirmed by the harness.

| Harness     | Reads without asking                                                                                     |
| ----------- | -------------------------------------------------------------------------------------------------------- |
| OpenCode    | always; the plugin asks only before a write                                                              |
| Claude Code | the rule `mcp__plugin_desk-tools_desk-tools__*_read` in `permissions.allow` of `~/.claude/settings.json` |
| Codex       | always; Codex runs tools that declare `readOnlyHint` unasked, as the read tools do                       |
| Grok Build  | `grok --allow 'MCPTool(desk-tools__*_read)' --allow 'MCPTool(desk_*_read)'` (both rules; see below)      |
| Antigravity | the rule `mcp(desk-tools_desk-tools/<tool id>)` in `permissions.allow`, one for each read tool           |
| Hermes      | always; the plugin asks only before a write                                                              |

Where a write is asked about, and where it is not:

- **OpenCode** grants any action no rule names, so a write runs unasked unless
  a rule asks for it: add the `desk_*` rule shown under
  [OpenCode](install.md#opencode). OpenCode V2 can be set to answer its prompts
  by itself, with `session.permissions` as `autoaccept` in `cli.json`. It still
  asks you about an administrative tool, such as one that moves files.
- **Claude Code** asks before every call of an administrative tool, whatever a
  permission mode or an allow rule says, and offers no answer that lasts. The
  [conventions](conventions.md#write-classes) list the classes.
- **Codex** asks before every write because of the plugin's approval mode.
  Under `codex exec` it refuses with "MCP tool call requires approval, but
  approval policy is never". For bounded jobs, see
  [Writes no one is there to approve](#writes-no-one-is-there-to-approve).
- **Grok Build** under `grok -p` refuses a write it cannot ask about, unless it
  is allowed beforehand.
- **Grok Build** calls the plugin's tools through its `use_tool` tool, and the
  agent often names a tool without its server first. Grok checks the rules
  against the name as given, so the server-qualified rule alone does not match
  that first call. The second rule matches the short name; a write still
  matches neither.
- **Antigravity** asks before any MCP tool no rule allows, reads included, and
  names the plugin's server `desk-tools_desk-tools` (plugin,
  then server). `agy -p` refuses a tool it cannot ask about.
- **Hermes** `hermes chat -q` refuses a write it cannot ask about; `hermes -z`
  and `--yolo` skip approval, so writes then run unasked. For bounded jobs, see
  [Writes no one is there to approve](#writes-no-one-is-there-to-approve).

The tools that make a project and change its record are ordinary writes and no
administrative ones. In a session that you have set to approve by itself they run
unasked. What a change replaces lies in the trash of the
[records](records.md#changing-one-and-letting-it-go).

The tool that puts the
[links to clones](tools.md#keeping-the-links-in-order) in order,
`desk_project_link`, is one that you can allow for good: it loses nothing,
since the only things it replaces or takes away are links that it can derive
again. Where the call names a project, `Allow always` in OpenCode saves the
folder of the links in that project, by its absolute path. A call over every
project has nothing to save there, so allow the tool by a rule, as your harness
names it. Where the layout names a folder for links, a change of a record's
repositories puts them in order under the answer to that change.

A call a tool's `gate` refuses never runs, whatever the answer. Neither does
one the tool finds it must refuse while it describes the call for the prompt,
such as a call on a record that is gone. OpenCode and Hermes refuse both
before they ask, so no prompt shows them; Hermes blocks the call with the
tool's error. Claude Code, Codex, Grok Build and Antigravity draw their own
prompt before the MCP server sees the call, so they may still ask about it;
the server or the tool itself then refuses it.

OpenCode and Hermes also get what a call carries, as far as the tool can tell.
When it cannot, because what it reads is out of reach, they get only what the
tool is about to do and its targets. A tool for which that is not enough, such
as one that moves files, is refused instead, with the reason, and can be called
again once that is fixed.

## What a prompt shows

A tool that moves files gives the harness a text for the prompt: what goes
where, how large it is, whether more people will see it, and whether it replaces
a file. The arguments of the call name every item and its new place as well. How
much of that you see before you answer is up to the harness. This is what each
showed in December 2026, for calls of 1 to 30 items:

| Harness                      | In the prompt                         | How to see the rest                                                                      |
| ---------------------------- | ------------------------------------- | ---------------------------------------------------------------------------------------- |
| Hermes with `--tui`          | the whole text                        | —                                                                                        |
| Hermes, classic command line | the first ten lines, without the list | use `--tui`                                                                              |
| Claude Code 2.1              | the arguments, whole                  | —                                                                                        |
| Codex 0.160                  | some 60 characters of an argument     | set `DESK_TOOLS_CONFIRM=elicitation`: the server asks once more, with the whole text     |
| Grok Build 1.0               | the first lines of the arguments      | `Ctrl+F` shows as many as the screen holds                                               |
| Antigravity 1.6              | the name of the tool                  | `Ctrl+O` shows the arguments in the conversation                                         |
| OpenCode 2.6                 | the name of the tool                  | click the running call in the conversation, then the tool's row: they show the arguments |

Where you cannot see all of it, reject the call and ask for fewer items at once.
In a chat, Hermes cuts a prompt after 500 characters on Telegram and Slack and
after 300 on Discord. With [`prompt_max_chars`](settings.md) set to what your
harness shows, a longer list is refused before anyone is asked.

## The command that deletes

`trash empty` is for a person (see
[Emptying the trash](tools.md#emptying-the-trash)). It asks on a terminal, which
most agents' shells do not have. An agent can make one of its own, though, and
answer there. A rule on the shell keeps it from the command:

| Harness     | Rule                                                                                                                                                                                 |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| OpenCode    | `{ "action": "shell", "resource": "*desk-tools-cli*trash empty*", "effect": "deny" }` in `permissions`, below any rule that allows more                                              |
| OpenCode V1 | `"bash": { "*desk-tools-cli*trash empty*": "deny" }` in `permission`, below any rule that allows more                                                                                |
| Claude Code | `Bash(*desk-tools-cli*trash empty*)` in `permissions.deny` of `~/.claude/settings.json`                                                                                              |
| Codex       | none: a rule matches word by word from the first one on, and the version in this command changes; a `PreToolUse` hook can look for the text                                          |
| Grok Build  | `Bash(*desk-tools-cli*trash empty*)` in `deny` under `[permission]` of `~/.grok/config.toml`                                                                                         |
| Antigravity | `command(regex:npx -y -p @craftsamo/desk-tools@.* desk-tools-cli trash empty)` in `permissions.deny` of `~/.gemini/antigravity-cli/settings.json`; it matches from the first word on |
| Hermes      | `*desk-tools-cli*trash empty*` in `approvals.deny` of `~/.hermes/config.yaml`                                                                                                        |

They hold where approvals are skipped as well. But they compare the text of a
command, so a script that puts the words together gets past them: they keep an
agent from taking a wrong turn, and not one that is set on it.

## Writes no one is there to approve

A grant limits a job's writes to one tool, for at most 90 days. The person
decides the rest: the targets (named ones, or `*` for any), the bounds the
tool declares (one left out is no limit) and the calls per hour (left out,
any number). Every call made under a grant is logged. A grant never
overrides the host's permissions. The
[conventions](conventions.md#writes-no-one-is-there-to-approve) give the
contract.

1. In a session where a person answers, supply the key described under
   [Settings](settings.md), turn on the `grants` toolset alongside the job's
   toolset, and ask the agent to delegate. It calls `desk_grant_create`;
   the prompt shows the tool, targets, rate, days, every bound the tool
   declares (`no limit` for one left out) and the reason.
   Approve once.
2. Set the same key and `unattended` for the job only, for example
   `DESK_TOOLS_UNATTENDED=true`. Otherwise grants are not checked.
3. Let the host allow the write tool in that run, as below. The grant still
   bounds each call.
4. Revoke with `desk_grant_revoke`, or list grants and their use with
   `desk_grant_read`.

What lets a write reach the package when no one can answer:

- **OpenCode** `opencode run` rejects every question unless an allow rule
  names the tool (`"permission": { "desk_draft_ensure": "allow" }`) or the
  run starts with `--auto`, which V2 does not take as an answer for an
  administrative tool.
- **Claude Code** `claude -p` needs the tool in `--allowedTools`, as
  `mcp__plugin_desk-tools_desk-tools__desk_draft_ensure`. It denies an
  administrative tool even then, since nobody can answer its prompt, so a grant
  for one is of use in another harness only.
- **Codex** `codex exec` needs `approval_mode = "approve"` for that tool under
  the plugin's MCP server in `config.toml`
  (`[mcp_servers.<server>.tools.<tool>]`), since the plugin's default asks
  before every write.
- **Grok Build** `grok -p` needs both allow rules:
  `--allow 'MCPTool(desk-tools__desk_draft_ensure)'` and
  `--allow 'MCPTool(desk_draft_ensure)'`, for the qualified and short names
  described under [Reads and writes](#reads-and-writes).
- **Antigravity** `agy -p` needs
  `mcp(desk-tools_desk-tools/desk_draft_ensure)` in
  `permissions.allow`.
- **Hermes** `hermes chat -q` denies by `approvals.single_query_mode` unless
  allowed. `-z` and `--yolo` skip approvals and run the write; the grant is
  then the only bound.

### Limits

- A run with every approval skipped (Hermes `-z` or `--yolo`, an
  always-approve mode, an explicit `allow` for `desk_grant_create`, or a
  global OpenCode V1 `allow`) shows no prompt. A grant created there is not a
  person's answer, and it can be as wide as any target, no bound and no rate
  for 90 days: create grants only where the harness asks.
- An earlier copy of the grants directory put back whole is not detected.
  Expiry, at most 90 days, bounds what it can restore.
- Anyone who can read the key can sign grants. Keep it where the agent's
  tools cannot read it.
- The OpenCode V2 plugin forces a question for `desk_grant_create`
  through a hook; only hosts that offer that hook run it.

The OpenCode V2 service and Hermes gateway keep the environment they started
with; see [Settings](settings.md) before changing the job's variables.
