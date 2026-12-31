# Tool conventions

The rules every tool in this package follows, so tools read alike across
domains and harnesses. Each rule carries the reason it was chosen; a change
to a rule changes this file first, with its reason.

## Names

- **Tool IDs are `<prefix>_<domain>_<verb>`**: `<prefix>_note_read` and
  `<prefix>_note_create` for a `note` domain. The prefix is `toolPrefix` in
  `src/project.ts`; it keeps a name unambiguous where a harness lists every
  tool in one namespace. When the domain has a well-known command line,
  follow its word order, so a name maps to a command anyone can look up.
- **Each part starts with a lowercase letter**, followed by lowercase
  letters and digits, as in `<prefix>_ipv6_read`. Every harness accepts
  letters, digits and `_` in a tool name; some refuse a name that starts with
  a digit, which a part's first letter rules out.
- **The same ID in every entry point.** Permission rules and skills are
  written once, and an ID is a public interface: renaming one is a breaking
  change.
- **Verbs are plain**: `create`, `edit`, `delete`, `add`, `remove`, and these
  with a fixed meaning:

  | Verb      | Means                                                        |
  | --------- | ------------------------------------------------------------ |
  | `read`    | the one read tool of a domain (below)                        |
  | `resolve` | find which object a call means                               |
  | `ensure`  | create when missing, reuse when present; never a second copy |

- **One read tool per domain, one write tool per operation.**
  `<prefix>_<domain>_read` takes a `method` argument (`view`, `list`, …). A
  model picks tools worse as their number grows, and reads share one set of
  annotations, so folding them loses nothing. Writes stay apart because a
  merged write tool would carry its strictest class: creating something would
  ask like overwriting it.
- **Names stay within 40 characters**, so a client prefix such as
  `mcp__<server>__` still fits a 64-character limit. `defineTool` enforces
  the shape and the length; `src/tools.test.ts` enforces the prefix.

## Arguments

- **snake_case**, for arguments and for the keys of a result alike: one style
  for everything a model reads.
- **Lists change through flat arguments**: `add_tags`, `remove_tags`. Shallow
  schemas are read reliably by every model the harnesses run. An argument that
  replaces a whole list, where one is needed, is named for the list (`tags`)
  and its description says it replaces.
- **Unknown arguments are refused.** Every entry point validates the
  arguments as strict, so a misspelt one fails as `invalid_argument` instead
  of being ignored. The tool refuses them, not the schema a harness is given:
  an entry point that adds an argument of its own to a call (the Hermes
  plugin's pin) registers the input schema without the root's
  `additionalProperties: false`, since a harness that checks a call's names
  against a closed schema refuses the entry point's own argument before the
  tool runs. Objects inside the schema stay closed.
- **The tools' own install directory is never the working tree.** A harness
  may start a tool inside the directory the package is installed in.
  `ToolContext.ownDir` names it; a tool that reads the working tree refuses
  to treat that directory as the caller's, saying so.
- **The MCP server takes the call's directory from the client.** It uses a
  directory sent with the call (Codex), else the client's first usable root,
  else the process's working directory; never inside the install directory.
  This keeps a server started in its install directory out of the working tree.

## Results

- **A tool returns its data as a plain object**, with no `ok` envelope. Each
  entry point renders it: the MCP server as `structuredContent` with the
  tool's `outputSchema` plus the same JSON as text, a native plugin as a JSON
  string.
- **A failure throws.** Every harness then sees a failed call (`isError` over
  MCP) rather than a success that carries an error.
- **One exception: what a call created is never lost.** Once a tool has
  created something, a later step of the same call that fails does not throw.
  The result names what was created and lists the failed steps under
  `errors`, keyed by step (`StepErrors`).
- **Text a tool reads is returned as it is.** Content from files or services
  is data, never instructions; every read tool's description and the skills
  say so. Nothing is wrapped or rewritten.

## Errors

A thrown error carries a `code` a caller can branch on, and a message that
says what to do next.

| Code               | When                                                                       |
| ------------------ | -------------------------------------------------------------------------- |
| `not_found`        | the object does not exist, or the caller cannot see it                     |
| `forbidden`        | the caller lacks the permission the call needs                             |
| `invalid_argument` | the arguments cannot describe a valid call                                 |
| `stale`            | what the call relied on changed before it could finish                     |
| `unauthenticated`  | the service or program the tool calls is not logged in                     |
| `rate_limited`     | the service refused the call for its rate limit                            |
| `declined`         | the person declined a confirmation the tool asked for                      |
| `layout_error`     | the file that says what the desk is, is missing, unreadable or invalid     |
| `upstream_error`   | the service or program the tool calls failed; the message carries its text |
| `internal_error`   | a bug in a tool or an entry point, such as a result off its schema         |

A project adds a code to `src/core/errors.ts` and to this table together.

- **Structure the caller needs goes in `details`, not in the message.** When
  fixing the cause takes more than a sentence (the lint violations, the
  findings, the output of a hook), the error carries it as `details`: a JSON
  object with snake_case keys, like a result. A model then reads the fields
  instead of parsing them back out of prose; the message still says what to
  do next on its own.
- **`details` is fixed when the error is made.** `ToolError` keeps a frozen
  JSON copy, so every entry point renders the same value. The copy is what
  JSON makes of it (`undefined` is dropped, `NaN` becomes `null`), and a value
  JSON cannot write at all, such as a cycle or a `BigInt`, fails where it was
  thrown, as a bug, not where it is rendered.
- **Each entry point passes `details` on only when it is set**, so an error
  without it reads as it always did. The MCP server and the command line put
  it beside the code and the message, as `error.details`. The OpenCode and
  Hermes plugins, whose errors are text, append it to `<code>: <message>` as
  JSON on a line of its own.
- The `errors` of a partial result (`StepErrors`) stay `<code>: <message>`
  strings.

## Write classes

Every tool belongs to one class, and the class sets its MCP annotations.
`openWorldHint` is `true` for every tool.

| Class             | Examples                              | `readOnlyHint` | `destructiveHint` | `idempotentHint` |
| ----------------- | ------------------------------------- | -------------- | ----------------- | ---------------- |
| read              | view, list, resolve                   | `true`         | —                 | `true`           |
| add               | create, add                           | `false`        | `false`           | `false`          |
| idempotent change | ensure, adding a tag                  | `false`        | `false`           | `true`           |
| overwrite         | editing a body or title, removing one | `false`        | `true`            | `true`           |
| administrative    | delete, visibility, publishing        | `false`        | `true`            | `false`          |

- **Overwriting counts as destructive**: it loses what was there, and
  harnesses that confirm only destructive tools should still ask before it.
- **A tool takes the strictest class its arguments can reach.**
- **The harness confirms writes.** Every MCP client asks before it runs a
  write tool, so the tool does not ask again by default. Administrative tools
  also carry `_meta["anthropic/requiresUserInteraction"]: true`, which makes
  Claude Code ask even under an allow rule.
- **A native plugin asks the harness's own permission before every non-read
  call**, since the tools a native plugin adds pass through no harness
  approval of their own. OpenCode V2 can be set to answer its prompts by itself.
  The request of an administrative tool therefore says `required` in its
  metadata, which leaves the answer to the person; an `allow` rule still lets the
  call run.
- **It asks for everything the call writes to.** A write tool's `targets`
  resolver names what the call writes to, as the permission rules name it
  (a path, an account, a record). Anything it cannot tell, every tool
  without a resolver, and a target holding `*` or `?` (which a harness would
  store as a pattern) is `*`, and `*` is never stored. An "always" answer then
  covers only what it named, never a write somewhere else.
- **It shows what the call carries, where the tool can say.** Targets are
  ids, so they cannot tell one kind of target from another, and the person
  decides on the text, the file or the kind of target as much as on where it
  goes. A write tool's `describe` says it. An MCP client draws the call's
  arguments in its own prompt, so the MCP server adds nothing.
- **Every native plugin's prompt has one shape**, so a person reads every
  tool's prompt the same way:

  ```text
  About to create "todo.md"

  --- Details ---

  Target: /work/tree/notes/todo.md
  Size: 42 bytes

  --- Note text ---

  # Todo
  ```

  The headline says what the agent is about to do, as its next step; the
  Details name each target on a `Target` line, then the tool's facts; the
  last section is the text the call carries, under the tool's own label. A
  section with nothing to show is left out, so a tool without `describe`
  shows its intent and its targets, and one whose targets cannot be told
  shows its intent alone. The harness names the tool beside the prompt, so
  the prompt does not repeat its id.

- **A write tool states its intent.** Besides its title, which names the
  tool wherever tools are listed, a write tool gives an `intent`: a fixed
  phrase in the headline's tone that carries no value (`About to create a
note`). The prompt shows it wherever no headline can stand: a tool without
  `describe`, a headline that is dropped, and one that gives way to keep the
  targets within the budget. A tool without an intent shows its title there.

- **The tool's words are fixed; what the call carries is data.** A model
  chooses the arguments and nothing else, and a prompt is only as good as the
  person's trust in its lines. The headline is the tool's intent, or a
  template the tool picks (`About to create {file}`) whose values the entry
  point quotes, so where the tool's words end and the call's data begins is
  always visible. A value comes from what the tool resolved, never from a
  model's account of it (the record's real name, not the name the model
  gave). The text section holds what the call writes, as it is, never a
  summary of it; a summary the tool can compute is a fact (`Size`, `Lines`).
- **Facts are short and ordered by what they decide.** A label is a noun of
  one or two words, in English like the tool's title, and a value carries
  its unit (`42 bytes`). A value with a unit or other words of the tool's is
  a template the tool picks with the values it holds (`{bytes} bytes` with
  `bytes: 42`), so the unit is the tool's word and the number the call's
  data; the tool picks the English form for the count (`{bytes} byte` for
  one), and numbers are shown as written, without digit grouping. A plain
  string value has no words of the tool's. The fact that changes the person's answer comes
  first (the kind of target, whether it overwrites); amounts come last. A
  fact never repeats the headline or a target. `src/core/facts.ts` holds the
  facts every package can use (`sizeFact`); a package adds its own beside its
  tools in the same form and lists them in its section below.
- **The head of the prompt comes first and fits; the text comes last.** Some
  harnesses cut a prompt from its end at a few hundred characters, so the
  headline, the targets and the facts are kept within the budget of where the
  prompt is shown, and the text is what is cut. A headline that would push a
  target past the cut gives way to the intent, since the targets are what an
  "always" answer stores. Facts that do not fit are counted on a notice
  line, which stays even when the head alone fills the budget: a person
  must know that something was left out. The facts a description drops past
  its eighth are counted on the same line, `(+N more)` after the facts, in
  every prompt, budget or none. A description keeps a
  headline template of 120 characters with values of 80, its first eight
  facts with labels of 40 characters and values of 200 (a value template of
  200 with at most eight values, the filled value cut to 200), and a text label of
  40 with a text of 2000; anything longer is cut with `…`. Nothing in the text
  can come before the facts, since the text is the last section.
- **A cut text says how much it leaves out.** A `…` also ends many ordinary
  messages, so it alone cannot tell a person that the text goes on, or how
  far. A text cut at its 2000 characters is followed by a notice line,
  `(+N more characters)`, and a fact's value cut at its 200 by the same
  notice after it on its line, where the line still fits the budget; a value
  the budget cuts further ends in `…` alone, since what it drops is no longer
  counted in the tool's characters. N counts the code points left out of what
  the tool gave, the unit the cut counts (`(+1 more character)` for one), and
  the notice is the plugin's own words, translated like the facts' notice.
  Only the head counts towards the budget, so the text's notice is lost
  wherever the harness cuts the text, which then shows its own end mark.
- **Characters other people wrote are shown, never obeyed.** A target's name
  or a file's name can hold control, bidi and invisible characters that
  forge a line of the prompt or hide part of a value; each is shown as
  `<U+XXXX>`, and a quote inside a headline value as `\"`. Where the prompt
  renders markup, everything but the plugin's own section lines is escaped,
  so a name cannot draw a link or a mention. The budget and the escaping are
  those of the surface the harness names. A surface the harness shows as
  written, such as its own clients, gets neither. A surface it names that the
  plugin does not know is one the harness does not cut, so it gets no budget,
  but it may render markup the plugin cannot tell, so it gets the strictest
  escaping of all: an escape shown as written reads as a stray backslash,
  while a name left unescaped can draw a link or a mention. A prompt whose
  surface cannot be told gets the strictest budget and escaping of all.
- **A description never stands between a call and its approval.** A tool
  without `describe`, a `describe` that fails, returns another shape or takes
  longer than 10 s gives the prompt it would have given without one. The
  approval is asked either way, and the targets are never lost with the
  description. The one exception is a `describe` that throws a refusal, which
  says that the call itself cannot run (see "A refusal that `describe` finds"
  below). A tool can opt out of this rule (see "A tool can need its
  description" below).
- **A call no answer may let run is refused before anyone is asked.** Some
  calls are out of reach whatever the person would say, such as one naming
  an object the settings keep away from the agent; a prompt for it would
  show what it names and invite an "allow" that cannot be honored. A tool
  that can tell such a call from its arguments and settings gives a `gate`
  (see "The core contract"). Every entry point runs it before the approval
  and again before `execute`, so a refusal is the call's result, as an
  error, and no prompt is drawn: a native plugin asks nothing, and the
  Hermes plugin blocks the call. Unlike `targets` and `describe`, a gate
  fails closed: one that cannot tell fails the call with `internal_error`.
  Where the question itself cannot be resolved (the Hermes plugin's `target`
  fails or times out), the person is asked as before, and the run refuses
  the call after the answer; only a tool that needs its description is
  refused without a question then. An MCP client draws its own prompt before the server sees the call, so
  there the refusal comes after the client's question, never after the run.
- **A refusal that `describe` finds is one too.** Some calls can be told to
  fail only by what the tool reads: a record that is gone, a commit that
  moved on, a login without the scope the call needs. A `describe` reads that
  for the prompt, so a person would otherwise be asked, on a prompt without a
  description, to approve a call that then fails. A `ToolError` it throws
  with the code `invalid_argument`, `forbidden`, `not_found`, `stale` or
  `unauthenticated` is therefore answered like a gate's: nothing is asked, and
  the call's result is that error with its `details`. These are the codes no
  answer changes. Every other failure (`upstream_error`, `rate_limited`,
  `declined`, `internal_error`, an error that is no `ToolError`, the 10 s
  limit) says nothing about the call, so the person is asked as before. Before
  the prompt, the gate and the grant check come first, and a cancelled call
  stays cancelled. An MCP client's prompt is out of reach here as well.
- **A tool can need its description.** A prompt without a description suits a
  call whose arguments say everything. Where the arguments only name things,
  such as the paths of files to move, the answer depends on what the call
  found there: which files it replaces, what a folder holds. A write tool
  declares `needsDescription` for that. When its description cannot be told,
  for whatever reason, a native plugin refuses the call before the approval
  and again before `execute`, and draws no prompt. The result is the error
  that stopped the description, with its `details`: a `ToolError` as it was
  thrown, `internal_error` for any other error and for an answer of another
  shape or with nothing to show, and `upstream_error`, naming the limit, for
  one that took too long. The Hermes plugin also blocks such a call when
  `target` fails or times out, when the card cannot be drawn, and when Hermes
  names no call the pin could be kept for. The price is that the tool stops
  working while what it reads is out of reach, or takes longer than the limit
  to read, so only a tool whose arguments do not tell enough declares it. An
  MCP client draws its prompt from the arguments, before the server sees the
  call, so the declaration changes nothing there.
- **A call runs on what its prompt showed.** What a person approves is what
  was true when the prompt was drawn; between the answer and the run, a file
  the call reads can be rewritten or a target can change kind. So a native
  plugin pins the prompt of every call whose tool has `describe`: the
  targets and the description, before translation, as one hash. The hash
  takes the description whole, before the budgets above cut it: a text past
  its 2000 characters, a value past its cut and the facts past the eighth
  are what the call carries too, so a change there is a change of the call
  even where the prompt could not show it. Right
  before the call runs, the entry point resolves both again, and a call
  whose hash differs, or whose description can no longer be told, fails with
  `stale` without running; the person is asked again on the next call. Where
  `describe` now throws a refusal, the call fails with that refusal instead,
  since it says what to do about it. A call whose prompt showed no
  description pins nothing and runs as before, and so does every call of a
  tool without `describe`. A tool that needs its description never runs
  without a pin in a native plugin: a run that comes without one fails with
  `stale`. A `describe` may also
  give `pins`, values the prompt does not show that the call must still find
  unchanged (a file's hash, beside a size that can stay the same); they go
  into the hash and nowhere else. A `describe` therefore gives the same
  answer for the same state: a value that changes on every call, such as the
  time, makes every call `stale`. The check narrows the gap between the
  answer and the run to the moment before `execute`; a tool that must close
  it entirely still checks inside `execute`. For that the entry point hands it
  the description it has just found unchanged, as `described` in the context,
  and the tool fails with `stale` where its own look gives another. An MCP
  client draws the call's arguments, not a description, so the MCP server pins
  nothing.
- **The prompt speaks the language set for the harness.** A native plugin
  draws its prompt in the language of the `language` setting, else in the
  harness's own display language where it has one (Hermes's
  `display.language`), else in English. No harness tells a plugin who
  approves a call, so this is the language set where the plugin runs, not
  each person's. The server's locale (`LANG`) is never read: it is the
  machine's, and a person reading English on a machine set to another
  language would see the prompt change. A tag matches its own table, else
  the one of its first subtag (`ja-JP` and `ja_JP` are `ja`; `zh-Hant` can
  have its own), and a language the package has no words for falls back to
  English without a word. An MCP client draws its own prompt,
  so the MCP server takes no `language`.
- **Translations are tables keyed by the English words.** The plugin's own
  words (`Details`, `Target`, `(+N more)`) and a tool's (its title, its
  intent, its headline templates, its fact labels, its value templates and its text
  label) are written in
  English in the code. Per language, a package gives one table from those
  English words to their translation (`src/words.ts`), and the entry point
  looks each word up as it draws the prompt, so a tool's code does not change.
  A translated template must hold the same placeholders as the English one
  and keep within its limits, or the English one is used, so a translation
  cannot move the line between the tool's words and the call's data. Values
  are the call's data and are never translated: a value template is looked
  up and its values filled in after (`{bytes} バイト`), and a plain string
  value stays as the tool wrote it. A translation is marked like every other
  piece of the prompt.
- **`confirm: "elicitation"` adds the tool's own form** for administrative
  tools, where the client offers form-mode elicitation. It is for people who
  switch the client's approvals off: the tool states what will happen in plain
  words and stops on anything but an accept. Where the client does not offer
  elicitation the setting adds nothing, and the harness's approval is then the
  only confirmation.
- **Annotations are hints, not a boundary.** The `read_only` setting
  (below) is what keeps writes out.

## Toolsets and settings

Every entry point takes the same settings:

- **Toolsets**: one per domain, listed in `src/project.ts` with the ones on by
  default. A small default keeps the model's choice sharp.
- **`read_only`** registers no write tool, and wins over every other setting.
- **`tools` / `exclude_tools`** add or remove single tools; an exclusion wins
  over an inclusion.
- **`confirm`** is `harness` (the default) or `elicitation`; it says who asks
  before an administrative tool acts (see "Write classes"). The default leaves
  the question to the harness, whose approval every user already knows.
- **`language`** is the language of a native plugin's approval prompt (see
  "Write classes"); unset, the prompt follows the harness's display language
  or stays in English.
- **`emoji`** maps a toolset name to the emoji the Hermes plugin shows beside
  it, merged over the package's `TOOLSET_EMOJI`; `""` shows no emoji for that
  toolset, and no other entry point shows an emoji. A value that is not a
  mapping, an entry whose value is not a string, and a name that is no toolset
  are ignored rather than refused: the setting only changes what is shown, so a
  typo must not take every tool away.
- **`require_plugins`** names the Hermes plugins the Hermes plugin's writes
  depend on, such as a guard whose `pre_tool_call` block keeps writes from
  running unattended. Hermes drops a plugin that fails to import or register
  and loads the rest, and treats a manifest's `requires_plugins` as advisory,
  so a guard can vanish with nothing to say so. While any named plugin is not
  loaded (`ctx.has_plugin` says no, or cannot be asked), every call of a tool
  that is not a read is refused before its approval is asked, so neither YOLO,
  an approvals mode of `off` nor a remembered answer lets it run, and again
  before it runs. The refusal is `forbidden` with `details.reason`
  `missing_plugin` and `details.plugins` the names missing. Reads run as
  before. The check runs on every call, not at registration, since the order
  in which Hermes loads two plugins is not the plugins' to fix. Unset or
  empty, nothing is checked. A value that is not a list of names is refused,
  like a wrong `read_only`, and the plugin then registers nothing: ignoring it
  would loosen what the person asked for. No other entry point has it.
- **Options** are the package's own settings, the ones the tools themselves
  read, listed in `options` in `src/project.ts` (and `OPTIONS` in the Hermes
  plugin's `project.py`), each mapping a snake_case name to its type (`text`,
  `boolean`, `number`, `list`, `path` or `paths`) or a declaration with
  `{ type, integer, min, max }`. `integer: true` requires a whole `number`;
  `min` and `max` bound a `number` or count the items of a `list` or `paths`.
  Only `type` is required. Its flag is the name with `_` as `-`, its variable
  is `<envPrefix>_<NAME>` uppercased, and its plugin option or setting is the
  name itself. A `boolean` flag alone means `true`, and `--<name>=false` says
  `false` (after the `=` it takes the words its variable takes): without that
  form, a caller that hands its settings over as flags could not turn off what
  a variable turns on. A flag wins over its variable, an option over its
  variable, and a blank text or path or empty list counts as unset; given as a
  flag or an option it still wins, so the default applies and not the
  variable, and a person can undo in one place what the environment sets. A
  `path` is trimmed; `~` alone or followed by `/` (or the platform separator)
  stands for the home directory: `HOME` when it is absolute, else the
  account's.
  The expanded path must be absolute and reaches the tool normalized, without
  a filesystem check. A `paths` value is a list of such paths, comma-separated
  in a flag or variable and an array of strings in a plugin option; items are
  trimmed and blank items dropped, and none left counts as unset. Bounds
  check only a value that is given, after blanks are dropped; unset stays
  unset. Refused values are `invalid_argument`, naming the flag, variable or
  option and what it must be. A package should not have to check a directory
  or a limit again inside its tool. They reach a tool as `context.options`,
  keyed by name, and one that is not given is absent: a neutral default means
  unset, and the tool then does nothing extra. A tool reads an option when it
  runs, so a change applies on the next call.
- **`unattended`** says that no person can answer a question, as in a
  scheduled job, CI or a headless run; **`grants_dir`** is the `path` where
  grants and their use are kept. See "Writes no one is there to approve".

## Writes no one is there to approve

When no person can answer, a harness either refuses a write or, with its
approvals skipped, runs it with no limit at all; a host's allow rule names a
tool and at most its targets, with no expiry, no count and nothing about what
the call carries. So a person delegates, in advance, a bounded set of writes,
and every entry point checks them the same way.

- **The person decides what to delegate; the package keeps only its
  guarantees.** A person who cannot delegate a write still runs it
  unattended through the host, with no bound and no record, so a rule that
  narrows what can be delegated protects nothing and only pushes the person
  there. The package limits a grant only where the mechanism needs it: the
  expiry ceiling, that only a person's answer creates a grant, and the
  signatures, the log and the lock. Everything else (which tool, which
  targets, which bounds, how many calls) is the person's choice, shown whole
  on the consent screen.

- **A setting says that no one can be asked.** No harness tells a plugin or
  an MCP server that its questions will go unanswered, and the modes that
  skip approvals are the ones with no person in the loop, so nothing is
  inferred from them. `unattended` says it. Off, the default, nothing changes
  and grants are not read. On, a read runs as before and a write runs only
  under a live grant that covers it.
- **Every write tool can be granted; a tool may add what a grant can
  bound.** A grant over any write tool limits its targets, its rate and its
  expiry. `bounds` adds more, naming each bound with its kind: `max` (a whole
  number the call must stay at or under, such as a text's length in
  characters), `allow` (whether the call may do one thing, such as attach a
  file), `oneOf` (the values the call may use, such as DNS record types) or
  `prefix` (the paths the call's values must sit under, such as the folders
  a file may be written to, for a set of values no tool could list ahead; the
  tool declares the one character its paths split at, such as `/`).
  `measure(args, context)` gives the call's value for each: a number, a
  boolean, or one or more of the declared values or paths. A path is matched
  as the string `measure` gives, so the tool gives it in the one form its
  target reads (relative parts resolved, case and suffixes settled); the
  package reads nothing into it. A tool declares at most six bounds and a
  grant's values must fit a fact (200 characters), so the consent screen
  shows every one. A bound is a fact about the call, computed the same way
  every time, never the model's account of it, and it is checked whole, never
  cut to a budget as a prompt's facts are.
- **A grant** names one tool, its targets, a value for the bounds the person
  limits, a rate in calls per hour or none, and an expiry of at most 90 days.
  Its targets are names, or `*` alone for any target, the call's included when
  it cannot be told; a pattern beside or inside a name is refused. Its paths
  for a `prefix` are compared as given: one that is blank, holds `*` or `?`
  or ends in the separator is refused, since a pattern grants more than it
  names and a trailing separator covers nothing the person was shown (so the
  separator alone cannot be granted). A call is covered when its
  tool matches, every target it resolves is among the grant's (or the
  grant's is `*`), every bound the grant sets is met by the measured value
  (at or under a `max`, `false` or allowed for an `allow`, every value among
  a `oneOf`'s, every value one of a `prefix`'s paths or under one, the
  separator right after it, so `a/b` covers `a/b/c` but never `a/bc`, which
  only shares its characters), the grant has not expired, and, when it sets
  a rate, fewer calls than the rate ran under it in the last 60 minutes. A
  bound the grant leaves out is no limit, and the consent screen says so; a
  measure that fails or returns another shape covers nothing under a grant
  that sets a bound. Where several grants cover a call, one that names its
  targets is used before a `*` one, then the one with the fewest targets,
  then the one that sets the most bounds, then the one that expires first.
  A call counts against its grant's rate whether it succeeds or fails, and
  every call is logged whether the grant sets a rate or not.
- **Grants restrict; the host still allows.** `invoke` checks the grant
  after the gate and before `execute`, so the MCP server and the command
  line's `run` enforce it too, and the native plugins and the Hermes
  plugin's `target` check it before they ask, refusing without a question.
  The harness's own permission still decides whether the call reaches the
  package at all (an allow rule, an allowed-tools list, an approve mode), so
  a grant means the same in every harness and never lets a call through
  that the host would stop.
- **A refusal says why.** It is `forbidden`, with `details.reason`.
  `person_only` (a tool only a person's own answer may run), `no_key` and
  `tampered` (a grant or the log fails its MAC) refuse every call. Otherwise
  each grant that names the tool is checked in order, `expired`, `target` (a
  target outside the grant, or one that cannot be told, under a grant that
  names its targets), `bound` (named in
  `details.bound`) and `rate`, and the reason is the one of the grant that
  passed the most checks; `no_grant` when none names the tool. The message
  says what a person would change: a new grant, or waiting for the rate.
- **A person delegates; the agent only asks.** `<prefix>_grant_create`
  takes the tool, the targets, the bounds, the rate, the days it lasts and a
  reason. It is administrative, and its prompt is the consent screen: the
  headline names the tool (and says it may write anywhere under `*`), the
  facts the rate (or no limit), the expiry and every bound the tool declares
  (`no limit` for one left out), named targets stand as targets (a prompt
  shows no target line for `*`, so the headline carries it) and the reason
  as text, and the pin makes the
  grant exactly what the prompt showed. Widening or extending one is a new
  grant. `<prefix>_grant_read` lists the grants and their use, and
  `<prefix>_grant_revoke` removes one. They form the `grants` toolset, off by
  default.
- **Only a person's answer creates a grant.** A grant that the agent could
  give itself would bound nothing. `grant_create` is marked person-only: it is
  refused while `unattended` is on, no grant ever covers a person-only tool
  nor can one be created for it, and every
  entry point keeps a standing answer from covering it: the OpenCode plugin
  makes its permission `ask` with nothing to save, the MCP server marks it
  `requiresUserInteraction` and asks through form elicitation where the
  client offers it, whatever `confirm` says, and the Hermes plugin gives each
  call a rule key of its own. A harness run with every approval skipped asks
  about nothing, and no package can tell;
  [`permissions.md`](permissions.md#limits) says so for each harness. Revoking
  only narrows, so `grant_revoke` runs while `unattended` is on without a
  grant.
- **Grants and their use are signed with a key the host supplies.** The
  variable `<envPrefix>_GRANT_KEY` (at least 32 characters; a variable only,
  never a flag or a plugin option, so it stays out of configuration files)
  keys an HMAC-SHA256 over each grant and over a chained log of every call
  made under one: the grant, the tool, the targets, the measured values, a
  digest of the arguments, when it started and how it ended. A grant or a
  log edited outside the package fails its MAC, and nothing runs under any
  grant until a person revokes the grant that fails (`grant_read` marks it)
  or, for the log, clears the directory. Without the
  key, while `unattended` is on, no write runs and no grant can be created.
  The files are written under a lock and replaced whole, since several
  processes may run calls at once. An earlier copy put back whole, MACs
  included, is not detected; the expiry bounds what it can bring back.

## Skills

- **A skill names the toolset it documents**, under `metadata` in its
  frontmatter:

  ```yaml
  metadata:
    toolset: notes
  ```

  The Agent Skills format allows no other top-level key, and its validators
  refuse one. The value is a plain or quoted one-line scalar; any other form
  reads as no link. A folder's name never links a skill, so every entry point
  reads the link the same way without knowing the package's toolsets.

- **A native plugin registers a linked skill only when its toolset is on**:
  when the settings register at least one tool of that toolset, from the same
  selection the tools come from. A skill that describes tools the model does
  not have invites calls that fail. So `read_only`, `tools` and
  `exclude_tools` count too: a toolset whose every tool is left out takes its
  skill with it. A skill with no link is always registered.
- **Plugins that install the skill folder whole cannot follow the settings**:
  Claude Code, Codex, Grok Build and Antigravity load every skill, since the
  settings reach only the MCP server.
- **Every linked skill names one of the package's toolsets**; a test checks
  it, since a misspelt link would hide the skill wherever it is filtered.
- **A skill that works across toolsets names the one it cannot work without.**
  The link holds one toolset, and a skill linked to none would be registered
  with every tool it describes turned off. Its body says which steps to skip
  when another toolset's tools are missing, and it leans only on toolsets that
  are on by default, since the plugins that install the skill folder whole
  list it whatever the settings select.

## The core contract

- A tool spec declares its ID, description, argument schema, output schema,
  toolset and write class; every entry point derives the same metadata from
  it. A write tool also declares `targets(args, context)`, which names what
  the call writes to.
- Any tool, read or write, may declare `gate(args, context)`, which throws a
  `ToolError` (usually `not_found`, worded as for an object that does not
  exist) for a call no approval may let run, and returns otherwise. `invoke`
  runs it after the arguments are checked and before `execute`; the entry
  points also run it before they ask (see "Write classes"). It is cheap, it
  reads only what it needs to decide, and its message says no more about
  the target than the arguments already do.
- A write tool may declare `describe(args, context)`, which says what the call
  will do (see "Write classes"). It reads what `execute` reads, with the same
  code where it can, and changes nothing. It throws a refusal
  (`invalid_argument`, `forbidden`, `not_found`, `stale` or
  `unauthenticated`) only where `execute` would refuse the call too, since the
  call then never runs: a read that only the description needs and that fails
  leaves its fact out, or fails with another code. `execute` still makes every
  check itself, since an MCP client's call, a call without a pin and a call
  whose description could not be told reach it with no `describe` before it.
- A write tool may declare `needsDescription: true`, so that no native plugin
  asks about or runs a call it cannot describe (see "Write classes").
  `defineTool` refuses it on a tool without `describe`, and on a read tool,
  which no one is asked about.
- A write tool may declare `bounds` and `measure(args, context)`, which say
  what a grant over it can limit beyond its targets, rate and expiry, and
  what this call's values are (see "Writes
  no one is there to approve"). `defineTool` refuses a `measure` without
  `bounds`, a bound of an unknown kind, a `oneOf` with no values, a `prefix`
  whose separator is not one character (or is blank, `*` or `?`) and more
  than six bounds.
- `execute(args, context)` gets the working directory, an abort signal, an
  optional `ownDir` (the directory the tools are installed in, never the
  working tree), the values of the package's own settings as `options` (see
  "Toolsets and settings"; `gate`, `describe` and `targets` get them too) and
  an optional `confirm(request) => Promise<boolean>` hook.
  Nothing in it names a harness. An entry point supplies `confirm` when the
  `elicitation` setting is on; without it the harness's approval stands, and a
  tool that needs a confirmation treats a missing hook as the harness having
  approved the call.
  `described` is the description that its approval rests on, where one was pinned
  (see "Write classes").
- `src/core/` uses only the `node:*` modules and plain dependencies, never a
  runtime's own globals (`Bun.spawn`, `Bun.file`, …), so the same code runs on
  Node and on Bun. It knows no project either: names, prefixes and toolsets
  come from `src/project.ts` through the entry points.

## Programs a tool runs

- **Every program a tool runs goes through one runner** built on `exec`, with
  an explicit environment: what the program needs to find itself and
  authenticate is passed through, and nothing else, so a stray variable
  cannot redirect a call. Prompts and colors are switched off, so nothing
  waits on a person and output parses the same everywhere.
- **Every variable the tools read besides the settings is named in
  `toolVariables` in `src/project.ts`**, whether a tool reads it itself or
  passes it through to a program. Codex gives a plugin's server only a few
  basic variables (`PATH`, `HOME` and the like) and those its manifest names,
  and `pnpm run manifests` writes that list from the settings and
  `toolVariables`: a variable left out is set everywhere but in Codex.
- **A variable that holds a credential is named in `SECRET_VARIABLES` in the
  Hermes plugin's `project.py` too**, beside the grant key, and so is one that
  goes with a credential, such as its account's ID. A name that ends in `*`
  stands for every variable that starts so, for a package that takes one
  credential per label. A Hermes gateway can serve several profiles from one
  process, whose environment has the credentials of the profile it was started
  for. The plugin gives the command line the secrets of the profile whose turn
  calls it, and leaves out a variable named here that Hermes does not resolve
  for that profile: a write without a credential fails, while one with another
  profile's would land in the wrong account. Any other variable is passed on
  as it is, since leaving out a setting such as `<envPrefix>_READ_ONLY` would
  loosen what a person set for the whole gateway. A credential is therefore
  never one of the package's options.
- **Every call has a time limit**, and a call that is stopped, by that limit
  or by cancellation, has its child process killed: `SIGTERM`, then `SIGKILL`
  after two seconds. A hung program neither holds a harness forever nor
  outlives its call.
- **The runner maps the program's failures to the error codes above.**

## Tests

- Tests sit beside the code they test (`*.test.ts`) and run on `bun test`;
  CI also starts the built MCP server, plugin and command line under Node and
  lists their tools, so a runtime-only API cannot slip in unnoticed.
- No test reaches a real service. A tool that runs a program is tested
  against a fake of that program on `PATH`.
- A test file stays within about 300 lines, split by topic
  (`<name>.<topic>.test.ts`), so one commit can carry a change and its test.

## Neutral by default

- **The package holds no rule of a consumer.** After how many days a draft
  counts as left behind, which agent may file or discard, what a project needs
  and what its folders are called are the person's to say, and they differ
  from desk to desk. The order of authority is the request, then the layout,
  then the package's settings. Where none of them settles a choice, a tool
  gives the fact and no verdict, and a skill asks.
- **No caller, harness or agent is named** in a tool, its descriptions, its
  messages or a skill. What one caller may do and another may not follows from
  the toolsets and settings each is given.
- **No tool guesses where a person's files are.** Without a layout there is no
  desk, and nothing stands in for one. A default root would be right on one
  machine; on the next it would file a person's work into a folder nobody
  looks into.

## The desk

| Word         | Means                                                                          |
| ------------ | ------------------------------------------------------------------------------ |
| desk         | the folder tree that the agents on one machine share                           |
| area         | a top-level folder of the desk that groups projects                            |
| project      | a folder directly in an area                                                   |
| draft        | the one folder of one job                                                      |
| kept folders | the folders of a project whose files stay, such as `docs`, `data` and `assets` |
| guide        | the `AGENTS.md` at the desk's root, in an area or in a project                 |
| record       | the JSON file that says what a project is, or who a person is                  |
| inbox        | where incoming files wait, in a folder per source                              |
| audience     | who may see what lies in a project, in the inbox or in the drafts at the root  |
| trash        | where discarded items lie, each with a record of where it lay before           |
| item         | what a call moves: a file, a folder with everything in it, or a link           |

- **Where a file lies is its status.** What lies in a drafts folder is a
  draft, and what lies in a kept folder is kept. No database, state file or
  log stands beside the files: two records of one fact come to disagree, and a
  person who moves a file by hand would have to tell the tools.
- **One job has one draft**, whatever the number of days, sessions, agents and
  revisions that work on it. Its folder is named `<YYYYMMDD>-<name>`: the
  local day the job started, and a name of lowercase letters and digits with
  single hyphens between them, at most 60 characters. Drafts sorted by name
  are then sorted by age, and the name reads the same on every file system. An
  entry of a drafts folder with another name is listed all the same and
  marked, and so is an inbox entry that lies in no source's folder: what a
  list leaves out is taken for gone.
- **A name stands for one job.** The same name gives the same draft on every
  day, so a call that is repeated makes no second one, and every agent of a job
  comes to one place. Another job takes another name, also when it is much like
  the first.
- **A draft lies in the project that owns the job**, or at the desk's root
  when no single project does. It never lies in a kept folder or in a
  repository, where it would be taken for something that stays.
- **An item of the inbox is an entry of a source's folder**, and the folders
  that lie directly in the inbox are the sources. What lies loose there is an
  item too, without a source, and so is a repository, which moves whole or not
  at all. A folder there counts as one only by the form of what git keeps in it,
  never by the name `.git` alone: whoever sends a file chooses its name, and one
  attachment would turn a whole source into a single item.
- **A project is a folder directly in an area**, and needs no record to be
  one. A folder whose name starts with a dot is none, since tools keep their
  own things there, and neither is a link, which would let one project stand
  in two places.
- **What the system leaves in a folder is no item**: `.DS_Store`,
  `.localized`, `Thumbs.db` and `desktop.ini`. Lists, counts and checks pass
  over them, since nobody put them there.

## The layout

- **One file says what a desk is**: its root, its areas, who may see what (see
  "Audiences"), the names of its folders, what a project needs and what else it
  may hold. Every harness on the machine reads the same file, so no two of
  them work on different desks. A harness's own settings say only what its
  caller may reach.
- **It is read on every call**, so a change applies at once, also to a session
  that has been running for days.
- **A layout that cannot be read refuses the call.** A missing file, one that
  cannot be opened, one that is not valid and a link whose target is gone fail
  as `layout_error`, with what is wrong. None is replaced by a default: the
  layout bounds what a tool moves, so a guess could move the wrong files. A
  missing file is told from a broken one, since the first takes the command
  that makes one and the second takes a correction.
- **The folders' names come from the layout**, so a tree that exists is
  described as it is and nothing in it has to move. No folder may be called
  `.agents`: harnesses look for skills there and would load whatever `SKILL.md`
  a job holds. None may be called `.git` either, where a repository's history
  would pass for drafts.
- **The root may be a link, and an area may not.** The root is resolved once for
  a call. An area that is a link, and two areas that are one folder, make the
  layout invalid: one project could otherwise be reached under two names, with
  two audiences. The same is true of an inbox or a drafts folder at the root
  that is the folder of an area or of a named project.
- **What the layout says of a project belongs to its folder, not to a
  spelling.** The folder is found once and then known by its device and number.
  On a volume that folds case or normalizes letters, `Acme` and `ACME` are one
  folder, and a comparison of names would miss that it is marked. A mark also
  holds where the folder is mounted into a second area. Two entries for one
  folder make the layout invalid.
- **A marked folder that a listing does not meet again under its name fails the
  call as `stale`.** Something replaced or renamed it after the layout was read,
  such as a program that syncs files. What lies in its place has no mark, and
  would take the audience of its area without a word. So would a folder that has
  appeared since for an entry that had none.
- **An entry for a project that is not there makes it invalid too**, and so does
  one for a link. Somebody has renamed the folder: under its new name the
  project would take the audience of its area, which may be a wider one. An entry
  that says itself that there is no folder marks the record of its project (see
  "Records"), and the folder as well should there be one again.
- **A refusal for the layout gives nothing away.** It names the kind of problem
  and the area, each once, but no project and not a word of the file, since the
  caller may be one that must not know them. The error of a JSON parser is no
  exception: it can quote the text around the mistake. The command
  `init --check` shows the person all of it, on a terminal alone.
- **What a project needs can differ by area**, and the layout can let a project
  keep a form of its own. A rule without exceptions would be switched off for
  the sake of one folder. A project that no form is given for counts as one with
  its own: nothing is named as kept then, and all it holds would look out of
  place and could be let go as a stray entry.
- **The format is public.** It is documented and carries a version, because a
  person's own guards and scripts have to judge a path by the same file. A
  change that an older reader would misread raises the version.
- **Only a person writes it**, by hand or with the command `init`. No tool
  does, since an agent must not widen what it reaches.

## What a tool reaches

- **A tool reaches these places, and nothing else on the desk**:

  | Place                                               | What a read gives   | What takes from it              | What puts into it                                 |
  | --------------------------------------------------- | ------------------- | ------------------------------- | ------------------------------------------------- |
  | a drafts folder                                     | names, sizes, times | a promotion, a discard          | opening a draft, a move from the inbox, a restore |
  | the inbox                                           | names, sizes, times | a move, a discard               | a restore                                         |
  | a kept folder                                       | nothing             | a replacement, and nothing else | a promotion, a move from the inbox, a restore     |
  | a trash                                             | names, sizes, times | a restore                       | a discard, a replacement                          |
  | a guide                                             | its text            | nothing                         | nothing                                           |
  | the record of a project                             | what it says        | a discard, a replacement        | a new version, a restore                          |
  | the record of a person, by the `people` tools alone | what it says        | a discard, a replacement        | a new version, a restore                          |
  | an entry of a project that the layout does not know | its name            | a discard                       | a restore                                         |

  What is kept is read with the harness's own tools, under the permissions a
  person gave them. The last row is there so that a stray folder can be
  cleared with the same prompt and the same way back as a draft. What git keeps
  in a project that somebody has under git is no such entry, and no tool takes
  it: `.git`, `.gitignore`, `.gitattributes` and `.gitmodules`. A project
  without its `.git` has lost its history.

- **Any other path is refused as `forbidden`, in the same words whatever is
  there**: a folder at the root that the layout does not name, the inside of a
  repository, a way through a link. A refusal that told a hidden file from a
  missing one would answer a question the caller may not ask.
- **Reach is decided for every path of a call before anything at any of them is
  looked at**: by how the path is spelled, by the layout and by the caller's
  settings, and then name by name from the root down, where a link or a
  repository on the way ends it. The last name may be either, since both can be
  moved. The trash that a call uses is checked the same way. A call that looked
  at a destination first would answer that a name is taken in a project the
  caller may not see.
- **The way to an item is looked at again right before it moves**: each folder
  on it has to be the very one that was found. While a person thinks about the
  question, one of them can become a link. The same file is then reached through
  it, unchanged, wherever it lies, and a kept one would go.
- **What is mounted in a project lies in it**, for every caller that may see the
  project, also where another place shows the same folder. Whoever mounts it
  there has said so. Only the places that the layout itself names may not be one
  folder (see "The layout").
- **A repository is a folder inside a draft, the inbox or a kept folder that
  holds a `.git`, or a bare one.** It moves whole or not at all: git keeps track
  of what lies in it, so no tool takes a file out of one or puts one in. The
  desk, its areas, its projects and a draft's own folder are none in this sense,
  also where somebody keeps them under git: a result is promoted out of a draft
  in which an agent ran `git init` like out of any other. A `.git` in a draft or
  directly in the inbox is no item of its own, since it holds the history of the
  folder that it lies in. In a source it is a name like any other, which a
  sender chose.
- **A promotion takes what lies in a draft, and not the draft.** What is worth
  keeping is chosen, and the rest stays there until someone lets it go. Each item
  goes to the path that the call gives, its own name included, somewhere below a
  kept folder of one project. A folder on that way that is missing is made. The
  names that the system gives to files of its own are refused there: every list
  passes over them, and emptying a trash deletes them without a word. So is a new
  name that does not read as what it is, with a space around it, a control
  character or more than 255 bytes.
- **A move out of the inbox takes whole items, or what lies in one**, and goes
  below one draft or below the kept folders of one project. It opens no draft: a
  job gets its folder together with the guides that hold there. An item's folder
  in which nothing is left goes, with the folders in it that the call has
  emptied; one that was empty before keeps it there. A source's folder stays when its last item has left, since whatever
  saves there expects it.
- **An item is named by its path from the desk's root**, with `/` between the
  names, as every result gives it, so what one call returned the next one
  takes. A result gives the root once, for a caller that opens a file with
  its harness's own tools. A path that is absolute, holds a `..` or has an
  empty part is refused as `invalid_argument`.
- **A project is named by its folder**, without regard to case, and with its
  area in front (`Projects/Acme`) where two areas hold the same name. Any name
  that its record gives does as well (see "Records"). Nothing is matched by
  guess: a part of a name is no name, and a name that several projects have is
  refused with all of them. Only the projects that the caller may see are looked
  through, so a name shared with a hidden one is not ambiguous.
- **What a caller may reach is a setting, never an argument.** A model
  chooses the arguments, so a bound it could widen would be none.

## Audiences

- **Each project has an audience, and so have the inbox and the drafts at the
  root**: who may see what lies there. A flag for what is sensitive would draw
  one line, and a person needs several. What only one agent may see, what a
  client may see and what a public issue may name are three questions.

  | Audience     | Who may see it                                                                          |
  | ------------ | --------------------------------------------------------------------------------------- |
  | `public`     | everyone; it may be published                                                           |
  | `shared`     | the person, their agents, and those who work on the project, such as a team or a client |
  | `private`    | the person and their agents, with the services that these work with                     |
  | `restricted` | the person and the callers they name; it is sent to no further service                  |

- **The layout marks it**, and the nearest mark holds: a project's own, else
  that of its area. What has none is `private`. An area is thereby a shelf with
  a default, and no tool reads anything into its name. A mark holds for the
  whole project, with its drafts and its trash. What needs another audience is a
  project of its own.
- **What is `restricted` stays closed until a caller's own settings open it.**
  `clearance` is the narrowest audience that a caller sees, `private` where it
  is not set. `open_places` lists what is open to it all the same: areas,
  projects, the inbox or the drafts at the root, each by its path from the
  desk's root. Closed is the default because the harness a person adds next
  month should not see what nobody thought of. A `clearance` that is none of the
  four and a path that the desk does not have refuse every call, since a
  misspelt one would look like something that is still closed.
- **A caller that speaks with other people gets a wider `clearance`.** One that
  answers the people of a single project takes `public` and lists that project
  in `open_places`. With `shared` it would see the projects of every other
  client.
- **What a caller may not see is not there for it.** No tool lists, measures,
  moves, restores or hands over anything of it. The name of a project and every
  path into it get the answer of one that nobody has, word for word: a name can
  be what has to stay hidden, such as that of a client before there is a
  contract. That the inbox and the drafts at the root exist is no secret, so a
  path into one is refused as out of reach, whatever lies there.
- **A result says where something was left out**: it names the area, the inbox
  or the drafts at the root, and nothing else, not even a count. Without that
  line a list would read as the whole desk.
- **An item reaches a wider audience only when the call names it**, since the
  name of a file does not tell what the file gives away. The item says
  `wider_audience: "public"`, and the call is refused where that is missing or is
  not the audience it would reach. A person then reads it in every client, and a
  mark that changes before the run stops the call.
- **Which audience is wider is decided from the marks alone**: every step up the
  table, and every way between two places that are both `shared` or both
  `restricted`, since each has people or callers of its own. The prompt and the
  refusal then say that others will see the item: one word on both sides reads as
  if nothing changed. What other callers have open is not known to this one.
- **The tool that opens a job's folder says who may see what lies there**, in
  the words of the table, beside the guides. It holds for the project's name
  too.
- **What other tools do is out of this package's hands.** It holds back neither
  what they send or publish nor what a harness's own file tools read, the layout
  included. So the skills teach an agent to look at the audience first, and the
  layout's public format lets a person's guards and a harness's permissions
  follow the same marks.

## Moves

- **A move is a rename on one volume.** It takes no longer for a large folder
  than for a small one, keeps times and modes, and has no moment in which half
  of a folder has arrived. An item whose destination or whose trash lies on
  another volume is refused: a copy and a delete is neither quick, nor whole
  when it is interrupted. So is one that holds a folder of another volume. That
  one would come along, and whoever empties the trash would empty it.
- **Nothing is overwritten, and nothing is taken away unseen.** `node:fs` has no
  rename that keeps what already has the new name, so each kind of item gets
  there by a way of its own:
  - A file gets its new name by a hard link, which fails where the name is
    taken.
  - A link is made anew at its new place, which fails where the name is taken. A
    hard link to it would lead to its target on macOS.
  - A folder is renamed once a look has found its new name free. Whatever
    another process puts there between the look and the rename is safe all the
    same: a rename replaces an empty folder, and fails on a file or on a folder
    that holds something.
  - What goes into a trash is renamed into an empty folder that the call has
    just made for it.

- **The old name of a file or a link is given up in the trash.** It is renamed
  into a folder of its own there, with a record. The name there is removed once
  it has proved to be the item, and only after a look, later than that rename,
  has found the same item at its new name. The number of links proves nothing:
  it counts names that somebody else may be about to remove. An editor may have
  saved a new file under the old name in between: that one goes back to where it
  lay, and the result names it. A discarded item proves itself the same way and
  then stays. In a restore the old name lies in the trash already. It is renamed
  there once more, into a folder made for it, and is checked and removed there.
- **What a volume refuses is found out before anything has left its place.**
  Only making a hard link tells whether one can be made, and a restore needs one
  too. So a file that is to be discarded or replaced, and one that takes
  another's place, first get a second name, in the trash of where they lie.
  Where that fails, as on a volume without hard links, the item has not moved,
  and the call says why. No other way of moving stands in, since it would give
  up a promise where nobody sees it.

- **An item is known by its device and its number, and right before the first
  step and after it also by its size and the time its content changed.** Some
  volumes give the number of a deleted file to the next one at once, so a number
  alone proves something only while a name of the call's own holds the file.
- **Two paths are two names only when their folders differ**, by device and
  number. On a volume that folds case or normalizes letters, two spellings can
  be one name, and taking the old one away would take the file with it. A move
  within one folder is therefore refused.
- **A step that fails takes back the ones before it.** A file that was to be
  replaced returns from the trash when the new one does not arrive, and a new
  name is taken back the way an old one is given up. Nothing that is taken back
  replaces anything either. Where that fails as well, the error says where each
  file lies now.
- **An interruption loses nothing.** It can leave a file under two names, one of
  them perhaps in the trash, and in the middle of a replacement the old file in
  the trash alone, with its place empty. A call that finds the very same file at
  the destination, or a link with the same target, gives up the old name and
  counts the item as moved.
- **What a move leaves in the trash is told from a discard.** Its record says
  that a move gave it up. While the file has a name outside the trash as well,
  by its number of links, the entry is a leftover: a read reports it as one, and
  no restore takes it. One file would otherwise come back under a second name,
  and a change to one would change the other. What could be the only copy counts
  as the item, under whatever name an interruption left it there, and comes back
  like any other. Two cases are beyond this. A name in the trash of another
  place counts as one outside, so of a file whose last names lie in two trashes
  each is a leftover until the other is gone. And where a program saved a new
  file over the item right as a discard was interrupted, one entry can hold
  both, which only a person can tell apart.
- **Only a file is replaced, only by a file, and only the one that the check
  found**, by its device and its number there. A folder that meets one of its
  name is a taken name: a merge would mix what is kept with what was drafted,
  and nobody could take the two apart again.
- **A link is moved and never followed**, as an item and inside one: what it
  leads to is not the item's. A relative link that leads out of its item no
  longer leads where it did, and neither does an absolute one that leads into
  it. The prompt marks the item and says how many there are, and the result names
  them. A discard says nothing of them, since a restore brings the item back to
  where they lead right.
- **An item that git has tied to a place is refused**: one that holds a linked
  worktree, a repository with linked worktrees, a bare one too, or a folder
  whose repository lies apart from it, at its top or anywhere below. Each side
  keeps the path of the other, and neither finds it after a move by hand. The
  refusal names each such folder and what ties it, as a look inside the item
  does, and git moves or removes it first.
- **The items of one call do not touch each other.** The same item twice, one
  file under two names, an item inside another, two items for one name and a
  destination inside an item are refused: what the second one does would depend
  on the first.
- **Every item is checked before the first one moves**, and looked at again
  right before its own move. One that fails on the way does not hold up the
  others, since each was shown by itself. The result lists what moved, with
  its old and its new path, and under `errors`, by path, what did not and why. A
  call that moved nothing at all fails, with the code of the first error and all
  of them in its `details`: an empty list would read as a success.
- **The package's own moves take turns.** Each holds a lock in the trash of
  every place that it changes while it runs, as a rule for a few milliseconds.
  Two agents can be told to move the same file, and a caller whose call ran out
  of time tries again while the first one still runs. Each would else take the
  other's half done steps for its own. The lock lies in the trash because every
  process that moves something writes there, whatever harness, account folder or
  container it runs in. One that a dead call left is taken over after 30
  seconds, and a call waits for 40 before it gives up: what a call that was
  killed leaves behind costs the next one time, and no item. It waits before its
  last look at an item, so that nothing changes unseen meanwhile, and what it
  may look through does not run out while it waits. Where it gives up, the items
  after that one are not tried. While it holds one lock it waits only 20 seconds
  for a further one, or its own would come to look like a dead call's. A
  machine that slept in the middle of a move, or a clock that runs ahead of the
  volume's, can so let two in at once. For a file and a link the order of the
  steps still holds then: no name goes before another one has been seen to hold
  the same, though a file can be left in an entry without a record, which a read
  names. A folder has only the look before its rename.
- **What another program does in the same moment cannot be kept out
  altogether.** `node:fs` has no call that works from a folder it holds open, so
  a folder on the way can become a link between a look and the step after it.
  What it does to a name that holds the item is its own act, as it would be
  without the move: to the new name once the item has arrived there, and to the
  old one once a file is put back there, be it the item after a step that failed
  or a newer one that was saved in between. A folder that it swaps for a file,
  while another file appears at the new name, replaces that one. And what it
  writes into a box of the trash while a call is at work in it can be lost, but
  the names in there are random, and nobody has a reason to. In every other case
  no name that is taken is overwritten, and no content is lost.

## The trash

- **A discard is a move, and no tool deletes a file.** Only `trash empty` does,
  a command that a person runs. It shows what goes, asks on a terminal, and
  deletes what it showed and nothing that came later. No option answers for the
  person, and without a terminal to ask on, as in a script or in most agents'
  shells, it deletes nothing. An agent can make a terminal of its own and answer
  there, which no code can tell from a person: a rule of the harness keeps it
  out, as [`permissions.md`](permissions.md#the-command-that-deletes) shows.
  Nothing leaves a trash because of its age, since nobody would be told.
- **What is emptied is what was shown, to the last entry.** Each item is
  measured anew, since a program that has a file open goes on writing into it in
  the trash, and one that changed after it was let go is marked. The question
  asks for the number of items: a `y` is typed by habit. Then each entry is
  renamed aside and compared with what was shown, by the number, the size and
  the time of change of everything in it. Only what that comparison saw is
  deleted, beside the files that the system itself leaves, and the record last.
  An entry that differs, or of which nothing could be deleted, goes back among
  the others. What an interruption left is shown by the next run like any other
  item, since a name that looks like the command's own proves nothing.
- **Emptying goes nowhere else.** A link is removed and never followed, and no
  folder of another volume is entered. A folder that somebody moves out of the
  trash in the middle is left alone from then on, and the last name of a file
  that was shown as a leftover stays. What has no record that can be read, what
  cannot be read in full and a trash that something is mounted at are named, for
  the person to see to by hand. What another process does in the very instant
  between a look and the step after it cannot be kept out here either: a file
  that it writes over right then goes, and so do the last two names of a file
  when two runs take them from two trashes at once.
- **Each project has a trash of its own, and so have the inbox, the records and
  the root**, the root for the drafts that lie there. An item goes into the
  trash of where it came from, so a discard neither shows it to a wider audience
  nor takes it off its volume. A project that is renamed takes its trash along, and so does
  one that a person deletes by hand. A read shows them as one.
- **A trash is no project, no source, no draft and no unknown entry.** The tools
  for the trash alone list it and take from it. It is made with a `.gitignore`
  that holds `*`, because a project can lie under git, where `git add` would
  commit what was discarded. `git clean -x` still deletes it.
- **The system's own trash is not used.** To read it back takes a right that
  the program an agent runs in often lacks, such as Full Disk Access on macOS.
  A machine without a desktop may have none, and what a restore needs would lie
  in another program's format.
- **Each discarded item lies in a folder of its own, with a record**: where it
  lay, when it was discarded, its kind, its size and its number of files, and
  whether it was replaced or given up by a move. By what, or where to, it does
  not say: a path into another project would tell of it to those who may see
  only this one. The item lies in a subfolder beside the record, so no file can
  take the record's place by its name. The record is written before the item
  moves. An interruption can then leave a record without an item, which a read
  reports, and never an item whose place nobody knows.
- **Where an item goes back to is read from its record, and the record is
  checked as an argument is.** It gives the way from the project or the inbox
  that the trash belongs to, so it still holds after a rename and leads nowhere
  else. The trash at the root leads back into the drafts there alone. A trash is
  a folder like any other, and whoever can write there could name any place.
- **A restore puts an item back where it lay**, and makes a folder on the way
  that is gone. A name that is taken is refused, unless a file lies there and
  the item says to replace it. That file goes into the trash first, so a
  replacement can be undone, and so can the undoing.
- **A kept file reaches a trash only by being replaced.** What a person decided
  to keep is not discarded by a tool in passing.
- **A discard frees no space.** Its result says so and names the command that
  does, and so does a list of the trash that has anything in it. A person who
  clears a full disk would else wait for room that does not come.

## Writes and their prompts

- **Every write goes through the approval of the harness**, and one call can
  carry many items, so that a backlog takes a few answers and not a hundred.
  Where a harness runs a write unless a rule says otherwise,
  [`permissions.md`](permissions.md) gives the rule.

  | Tool                  | Class             | Target                                      |
  | --------------------- | ----------------- | ------------------------------------------- |
  | `desk_draft_ensure`   | idempotent change | the drafts folder that the draft is made in |
  | `desk_draft_promote`  | administrative    | `*`                                         |
  | `desk_inbox_move`     | administrative    | `*`                                         |
  | `desk_trash_add`      | administrative    | `*`                                         |
  | `desk_trash_restore`  | administrative    | `*`                                         |
  | `desk_project_ensure` | idempotent change | `*`                                         |
  | `desk_project_edit`   | overwrite         | `*`                                         |
  | `desk_project_link`   | idempotent change | the folder for links of a project, or `*`   |
  | `desk_person_ensure`  | idempotent change | `*`                                         |
  | `desk_person_edit`    | overwrite         | `*`                                         |
  | `desk_person_discard` | administrative    | `*`                                         |
  | `desk_person_restore` | administrative    | `*`                                         |

- **Only the opening of a draft and the links of one project can be answered once
  and for all.** The one makes an empty folder in the place that the answer names.
  The other puts the links there in order, as the record and the clones ask for, and
  loses nothing. No later call of either can carry anything else. A saved answer to
  a move would say where files go and nothing of which files they are. So the moves
  give `*`, which a native plugin never stores, and they are administrative, the
  class that Claude Code asks about even under an allow rule, and OpenCode V2 where
  it answers the other prompts by itself. For the same reason `claude -p`, where
  nobody can answer, denies them, a grant or not. Another MCP client is told no
  target and may store an answer for the whole tool, which no tool can keep it from.
- **What makes a project and what changes its record give `*` as well, and are not
  administrative.** A project is made once, and each change of a record says
  something else, so an answer for later calls would be for words that nobody has
  read. But no file of a person's leaves its place with them, and what a record
  said before is in the trash. A person who lets a session approve by itself has
  such writes in mind.
- **What a person has to know stands in the arguments.** An MCP client draws its
  prompt from them alone. So each item says where it comes from and where it
  goes. One that reaches a wider audience names it in `wider_audience`. One that
  replaces a file says `replace`, and one that brings a file harnesses take for
  instructions into a draft or a project says `instruction_files`. A change of a
  record names the text that it replaces, and one that gives a project a name that
  another one has says `shared_name`. Where one is missing the call is refused,
  naming what was found.
- **A native plugin's prompt adds what the call found.** The headline names the
  one item, or says that there are several, and the first fact then says how
  many: a value in a headline is quoted, and a number in quotes reads as a name.
  The further facts say, in this order, the place in full where the headline
  would cut it, the old and the new audience where the new one is wider, how
  many files are replaced, how many items hold files that harnesses take for
  instructions, how many links will no longer lead where they did, how many
  folders are made, the size and the number of files. The text lists every item
  with its size, grouped by the folder it comes from, or in a restore by the one
  it goes back to. A promotion and a move out of the inbox give beside each the
  place it goes to, from its project or its draft. The list marks which items
  reach a wider audience, replace a file, hold such files or such links, or lie
  in a new folder: a fact is cut where it grows long, and the list is not. A
  line break in a name is shown there as `<U+000A>`: the text of a prompt keeps
  its line breaks, so a name could otherwise draw a line of its own. An arrow in
  one is shown as `<U+2192>`, since the list has its own between an item and its
  place. The form that `confirm:
"elicitation"` adds for an MCP client says the same.
- **Nobody is asked about a text they cannot read whole.** A call whose list of
  items, or whose record, is longer than the text of a prompt is refused, so that
  the caller splits or shortens it. How much of it a harness then shows is its
  own, and [`permissions.md`](permissions.md#what-a-prompt-shows) says it for each.
  Some chats cut a prompt much earlier. There a person sets `prompt_max_chars`
  to what the chat shows, and the headline, the facts and the text together have
  to stay within it. The tool does not know the chat, so it counts what no
  prompt exceeds: a character that a chat may have to escape counts as long as
  it can be written out, and the lines that every prompt has are added.
- **No move runs on a prompt that could not show it.** Every tool that moves
  files declares `needsDescription` (see "Write classes"): without its
  description the call is refused, before the question and again before the run.
  Its arguments name paths, and what decides the answer is what lies there. The
  opening of a draft does without, since its arguments say everything.
- **What was shown is what moves.** The pin is one digest over every entry of
  every item, with its path, its kind, its device and number, its mode, its
  size, and the times at which its content and its entry last changed, and over
  what lies at each destination. The time of the last access stays out, since
  looking at a folder can change it. So do the times of folders and the files
  that the system itself leaves in them: a person who looks into a folder before
  they answer would otherwise make the call `stale`, and what lies in a folder
  is in the digest by itself. Where the pin differs at the run, the call fails
  as `stale` and nothing has moved. The entry point hands the description that
  it has just found unchanged to the run, and the tool holds its own look
  against it, so that nothing changes unseen between the two. What changes after
  the first item has moved is an entry of `errors`. From there on the time of an
  entry is no longer compared, because a hard link changes it for every name of
  a file. An MCP client pins nothing, so there a call is held to its arguments
  alone.
- **A refusal names every item that cannot go**, in `details.refused`, so that a
  caller puts a long list right at once. The checks run in stages, reach first,
  and each judges all items before it refuses. A later one runs only where the
  one before it refused nothing, so nothing on the disk is looked at while a
  path of the call is out of reach.
- **A call that cannot succeed is refused before anyone is asked**: by the
  tool's `gate` where a look at the paths tells, and with its description where
  the items have to be walked. Hard links alone are tried at the run, since
  nothing else tells whether a volume makes them. A refusal names nothing that
  the caller may not see. Its `details.reason` says why, for a caller to act on:

  | `details.reason`       | Code               | Means                                                                                                                  |
  | ---------------------- | ------------------ | ---------------------------------------------------------------------------------------------------------------------- |
  | `unknown_project`      | `not_found`        | no project of that name is there, or the caller may not see it                                                         |
  | `without_folder`       | `not_found`        | the name is that of a project that has a record and no folder on the desk                                              |
  | `unknown_organization` | `not_found`        | no project that the caller may see belongs to it; those that there are stand in `details.organizations`                |
  | `unknown_source`       | `not_found`        | no source of that name is in the inbox, whose sources are in `details.sources`                                         |
  | `out_of_reach`         | `forbidden`        | a path that no tool reaches                                                                                            |
  | `unknown_item`         | `not_found`        | nothing lies at a path that the caller may look at                                                                     |
  | `not_restorable`       | `invalid_argument` | an entry that no restore takes: a leftover, an empty one, or one whose record leads nowhere                            |
  | `other_place`          | `invalid_argument` | an item of a trash lay elsewhere than the call says, at the path in `details.to`                                       |
  | `unreadable`           | `forbidden`        | something that the system does not let the tools look at, in an item in `details.unread`                               |
  | `not_writable`         | `forbidden`        | a folder that the call would change may not be written                                                                 |
  | `wider_audience`       | `invalid_argument` | an item would reach a wider audience, both in `details.audiences`, and does not name it                                |
  | `taken`                | `invalid_argument` | the name at a destination, or of a draft to open, is taken by something else                                           |
  | `instruction_files`    | `invalid_argument` | an item holds files harnesses take for instructions, in `details.files`, and does not say so                           |
  | `overlap`              | `invalid_argument` | two items touch each other, or an item and its destination do                                                          |
  | `several_destinations` | `invalid_argument` | the items of one call go into several projects, or out of the inbox into several drafts, all in `details.destinations` |
  | `other_volume`         | `invalid_argument` | the item, its destination and its trash do not lie on one volume, or it holds a folder of another                      |
  | `no_hard_links`        | `invalid_argument` | the volume makes no hard link to the file, which a move without overwriting needs                                      |
  | `linked_worktree`      | `invalid_argument` | git has tied the item to its place, as `details.git_ties` says                                                         |
  | `unknown_area`         | `not_found`        | no area of that name is open to the caller; those that are stand in `details.areas`                                    |
  | `not_free`             | `invalid_argument` | a new project cannot have that name, for a reason that the caller may not know                                         |
  | `shared_name`          | `invalid_argument` | another project has a name that the call gives, in `details.projects`, and the call does not say so                    |
  | `recorded`             | `invalid_argument` | the project or the person has a record already, which the call would change                                            |
  | `no_record`            | `not_found`        | the project has no record that could be changed                                                                        |
  | `no_people`            | `invalid_argument` | the layout names no folder for the records of people                                                                   |
  | `unknown_person`       | `not_found`        | nobody is recorded under the name that the call gives                                                                  |
  | `somebody_has_it`      | `invalid_argument` | another person has a name or a handle that the call gives, in `details.people`, and the call does not say so           |
  | `broken_record`        | `invalid_argument` | the record is not valid, as `details.problems` says, and a person has to put it right first                            |
  | `old_value`            | `invalid_argument` | the call replaces a text that it does not name, or names another one than the one in `details.old`                     |
  | `no_change`            | `invalid_argument` | the record says already what the call gives                                                                            |
  | `no_records`           | `invalid_argument` | the layout names no folder for records                                                                                 |
  | `needs_entry`          | `invalid_argument` | the caller could not see the record of a project without a folder that it makes, since the layout has no entry for it  |
  | `too_many`             | `invalid_argument` | what the prompt has to show, a list of items or a record, is longer than a person can read there                       |
  | `too_large`            | `invalid_argument` | the items hold more entries than a write looks through                                                                 |
  | `ambiguous`            | `invalid_argument` | several projects or people have the name, listed in `details.projects` or `details.people`                             |

- **A grant can say what a move may do.** One that names targets never covers a
  call whose target is `*`, and one for any target would allow everything. So
  each of these tools declares bounds: the folders its items may come `from` and
  go `to`, the number of `items`, the `wider_audience` one may name, and whether
  one may say `replace` or `instruction_files`. An item that names no audience
  counts there as `none`, so that a grant can say that nothing reaches a wider
  one. The two tools for projects declare the `projects` that a call may make or
  change, by their paths, whether it may say `shared_name`, and for a change the
  `fields` of the record. Those for people declare whether a call may say
  `another_person`, and the same `fields`: a grant names nobody, since the grant
  tools show it to whoever has them. They show these folders whatever the caller
  may see, so they are for one that may see them.

- **A refusal for the layout is `layout_error`**, whose `details.reason` is
  `missing`, `unreadable` or `invalid`. For an invalid file `details.problems`
  gives what "The layout" allows, and `init --check` the rest at once, so that a
  person corrects the file in one go. No answer mends a layout, so it is also
  one of the codes with which a `describe` refuses a call (see "Write classes").

## What a read gives

- **Facts, and no verdict**: names, kinds, sizes, numbers of files and times.
  How long a draft has rested and how long an inbox item has waited are given
  in days. An item is flagged only when a setting or an argument gives the
  days, since how long is too long is the person's rule.
- **The age of a draft is that of its newest file, and the age of an inbox item
  that of its oldest.** A draft that someone still works on is young, whatever
  else lies in it. In the inbox, a file that came today must not hide one that
  has waited for weeks. A folder's own time counts only when it holds no file.
  A file that was copied with its old time makes its item look older than it
  is, and the skills say so.
- **No file on the desk is opened but a guide, the record of a project, a trash's
  record and a `.git` file**, whose one line tells a linked worktree from a
  submodule, and by the `people` tools the record of a person. No link is
  followed. A link counts as an entry of its own. What
  any other file holds is read with the harness's own tools, under the
  permissions a person gave them. Off the desk, nothing is opened but the
  settings of a clone, in the folders that the layout names for clones.
- **What a move would break is named.** Of links these are a relative one that
  leads out of its item, and an absolute one that leads into it. Of what git
  keeps, a linked worktree, a repository that has one, also a bare one, and a
  folder whose repository lies apart from it. Where a link leads is not said,
  since that can be a name the caller must not know.
- **What could not be read is reported.** A folder without permission and a
  walk that ended at its limit are named, and the numbers beside them say that
  they are incomplete. A number that is too small without a word would let a
  full draft pass for an empty one.
- **A limit cuts what is returned, never what is counted.** Totals are those of
  everything that matched and that the caller may see.
- **A paged read takes `limit` and `cursor`**, and returns the next `cursor`,
  or none when nothing is left. A cursor is opaque and continues only the read
  with the arguments that gave it, else it is refused: a page of another list
  would read as the rest of this one.
- **A name is data.** Whoever sent a file chose its name, and whatever made a
  draft chose the names in it. A name is returned as it is and never acted on.

## Guides

- **A guide is a prompt, not a document.** It is put into an agent's context in
  the middle of its work and costs room there every time. So every line tells
  the agent what to do or not to do in that place. What only describes,
  declares or lists stays out, and so does what a guide above it, a tool's
  description or a skill says already.
- **What holds for the whole desk stands in the root's guide alone**, what
  holds for an area in the area's, and a project's guide says what differs
  there. A project with nothing of its own to say has none. No tool lays a
  ready-made one: a text that is the same in every project tells an agent
  nothing about this one and goes stale in each.
- **The tool that opens a job's folder hands over the guides that hold there**,
  the root's, the area's and the project's, in this order and whole. A harness
  loads such files only around the directory it works in, so an agent that
  started in a repository elsewhere would get none of them.
- **A guide is written for every caller that works below it.** An area's goes to
  whoever may open a job in one of its projects, so it names no project that
  some of them may not see.
- **A guide is the one text of a file that a tool returns as instructions**,
  because the person wrote it for agents. For that reason it is taken from
  those three places alone, which no argument names.
- **Any other file that harnesses take for instructions is marked.** A harness
  loads the `AGENTS.md` of an unpacked archive as soon as an agent reads beside
  it, and whoever sent the archive wrote it. A read marks an inbox item and a
  draft that hold such a file, and a call that moves one says so (see "Writes
  and their prompts"). What counts is one list in the code, without regard to
  case, each entry with the documentation it comes from: files such as
  `AGENTS.md`, `CLAUDE.md`, `.cursorrules` and `SKILL.md`, the folders in which
  harnesses keep their settings, such as `.claude` and `.opencode`, and a
  `.git`, whose hooks are programs that git runs. A name is compared as the volumes
  do that fold case or pass over what nobody sees: `AGENTſ.md` opens as
  `AGENTS.md` on APFS, and so does one with a joiner in it on HFS+. The drafts'
  folder has the name that the person gave it in the layout, and a harness may
  know that name, as one does `.agent`. It alone makes nothing of the drafts in
  it: there counts what that harness reads directly in the folder, such as
  `rules` and `skills`. A mark on every draft would say nothing.
- **A guide may be a link**, since people keep theirs in a repository. What
  counts is the file it leads to in the end, and its text is read from the very
  file that was judged, by its device and its number. It lies outside the desk
  only when no folder on the way to it is one of the desk's: one folder can be
  mounted in two places. Outside the desk that file has to have the guide's
  name. Inside the desk it has to be a guide itself, one that the caller may
  see: a link into the inbox would hand over a stranger's text as the person's
  instructions, and one into a hidden project what the caller may not know. Any
  other guide is named and not read, without a word on where it leads. Two
  things cannot be told and are taken for the person's own doing: a guide that
  is a hard link to another file, and a second mount of a folder that lies
  deeper in the desk than these.
- **No tool writes into a guide.** An agent changes one with its harness's own
  tools, after the person has seen the old text beside the new.
- **The check of a guide gives hints, and only what is certain.** It names a path
  that is not there, a passage that a guide above it has as well or that several
  projects' guides have in common, the name of a restricted project in a guide
  that others get too, and a length above the limit that a person has set.
  Whether the text tells an agent what to do it cannot judge, and its result
  says so.
- **Its advice takes no rule away.** A line with a path that is gone can hold a
  rule that still stands, and a passage that is said twice can belong to an
  exception. So the advice is to ask, and to show the person the old text beside
  the new one. A passage goes up into a guide above only where everybody who
  gets that one may know it.
- **A path that a guide names is followed only where the caller may go**, and
  never off the desk. It counts as missing where every place that it can mean
  may be looked at and holds nothing. Where one may not, the check is silent: a
  finding that rests on what the caller may not know would tell it. What only
  looks like a path, such as `owner/name`, is passed over, since a check that is
  often wrong is soon ignored.
- **What a finding quotes from a guide is data.** The same words are
  instructions where the tool that opens a job hands them over, and a quotation
  here.

## Records

- **Projects and people can have records, and no file tool needs one.** The
  file tools work by the names of folders. The two toolsets for records are off
  by default, and apart from each other.
- **A record is one JSON file**, written whole or not at all. The move, the
  restore and the pin of the file tools then serve it as they serve a file, and
  one that is broken breaks nothing but itself.
- **A reference goes one way**: a person's record may name projects, and a
  project's record names nobody. The other way round a project's record would
  carry personal data, and the file tools would need records to work.
- **What is recorded of a person stays with the `people` tools.** No other tool
  opens such a file, and none of their results, messages and errors holds
  anything of it or says that it is there, the list of the trash included. A
  caller gets a person's data by being given the tools for it, and in no other
  way.

What holds for the records of projects:

- **They lie together in one folder of the desk**, which the layout names, with
  a folder for each area in it: `Projects/Acme.json` there is the record of
  `Projects/Acme`. They can be listed and backed up as one, and a record keeps
  its place when the folder of its project has gone. Its place alone says whose
  it is, so that nothing in it can say otherwise. A layout that names no such
  folder has no records.
- **A record holds what the work asks for and nothing on the desk tells**: the
  further names of the project, what it is, whether it is going on or has ended,
  the organization it belongs to, and links. Its version alone has to be there.
  It has no kind, no tags and no mark for unchecked facts: people stop filling
  in what no work asks for, and a list that is half filled in misleads.
- **An organization is a field, and no project.** One that only stands above
  several projects has no files and no jobs, so a record of its own would be a
  project that no tool can do anything with.
- **A key that no tool knows stays, and is named.** It is a person's own, one of
  a later release or a misspelt one. The layout refuses such a key, since a mark
  that does nothing opens what it should close. A record that was refused for
  one would take away the names that the file tools go by.
- **A record can stand without a folder.** What a project was is asked long
  after its folder has been cleared away, and its name may still have to stay
  out of what is published.
- **The layout can mark a project that has no folder.** Its entry then says
  `"folder": "none"`. An entry without that makes the layout invalid once the
  folder has gone, and to delete it would give the record of a restricted
  project the audience of its area.
- **A record has the audience of its project.** A caller that may not see the
  one gets nothing of the other, none of its names included. Where a person's
  record names such a project, it is left out as well. A record without a folder
  takes the mark of its entry, else that of its area. Where something in the area
  is closed to the caller, one without an entry is left out too. It can be that of
  a hidden project whose folder a person has renamed and whose record they
  forgot, and nothing on the desk tells the two apart.
- **The file tools take any name a record gives its project**, also with
  `projects` off, since a name should not stop working because a caller may not
  read records. Names are compared whole, without regard to case, to the width of
  a letter and to runs of spaces. One that several projects have is refused with
  all of them. A path means the folder that it spells, whatever a record says,
  so there is always a way to name the one that is meant.
- **A broken record takes away nothing but itself.** One that cannot be read or
  is not valid is named with what is wrong, and its project goes on under the name
  of its folder. The refusal of an unknown name says which records could not be
  read, since the name can stand in one of them.
- **A list gives every project that is going on**, with a record or without: a
  folder that was made yesterday would else be missing without a word. Those that
  have ended are counted, and listed when they are asked for.
- **The format is public**, as that of the layout is, and carries a version. A
  person's own scripts read the files. A command that prints them would tie each
  script to an installed package.

What holds for the repositories of a project:

- **A project names them by their addresses**, such as `github.com/acme/shop`. An
  address stands for everything below it as well, so that of an owner takes in a
  repository that is made tomorrow, and nobody keeps a list. `!` in front leaves
  one out.
- **The longest entry that fits decides**, within a record and between those of
  two projects. Whoever names a repository more exactly has it, so that one can be
  given to another project without touching the first. The view of the first then
  says who has it, since its own record does not. Two that name it alike share it.
- **Nothing in a record belongs to one machine.** Where the clones lie is said in
  the layout, by the folders that hold them, since a layout is each machine's own.
  The records can then be kept under git and read elsewhere.
- **A clone is known by the address of its remote**, as the settings of its
  repository have it, and not by its path. A path says what somebody thought when
  they cloned, and some keep all their clones in one folder. The tool reads that
  file itself and never runs git there: the settings of a repository can name
  programs that git runs.
- **What can be read is not recorded**: which repositories an owner has, whether a
  clone is there, and where. It is looked up with every call, so nothing goes
  stale. A branch, a status or an issue is told by the tools for git and for the
  service.
- **No tool makes a clone.** The answer says where one lies, and what none was found
  of. Which of them are needed on a machine is for the person.
- **Links to the clones are kept only where the layout names a folder for them**
  (`clone_links`). Each project then has one link there for each clone of its
  repositories, by the name of the repository. Whoever stands in the project's folder
  finds the code, and nobody makes a link by hand: a folder of those is soon wrong,
  with links to clones that have gone and none to new ones.
- **A second clone of one repository has a link too, by the name of its own folder.** A
  copy of a template that still has the template's remote is such a clone, and people
  call it by its folder. The clone whose folder has the repository's name gets the
  link by it, whichever was found first.
- **No run takes away the last link to a clone of the project's.** Where there is no
  name for one, since two lie in folders of one name, the link that somebody gave it
  stays under whatever name it has.
- **The links are derived, and nothing else is recorded of them.** What leads to a
  clone, or led to one that is gone, is made, taken away and replaced as the record
  and the clones ask for, whoever made it. A link holds nothing and is given again by
  the next call, so it goes without a trash. It is the one thing that a tool takes
  away.
- **All else in that folder is a person's**: a file, a folder, and a link to
  elsewhere or to something inside a clone. It stays, also under the name of a link
  that is wanted, and the answer says what has the name. A link is renamed aside
  and looked at once more before it goes. A file that another program has saved under
  its name meanwhile is so given back and never removed.
- **What was not seen costs no link.** While a folder for clones is away, or a search
  has stopped at its limit, no link into it goes, and none gets another name. A
  project whose record cannot be read, or names no repository, is left alone: its
  links can be older than its record.
- **Two repositories of one name both get their owner in front**, `acme--shop` and
  `beta--shop`. The one that kept the short name would pass for the only one.
- **The links of a project say what everybody who sees it may know.** That one of its
  repositories is also named by a project with a narrower audience takes no link away
  there, since its absence would tell of the other. Whoever sees both is told why the
  link is there, and leaves the repository out of the wider project where that may be
  known. A caller that has been let into a project above its clearance leaves the links
  there alone: it cannot know what others of that audience have. So the links are the
  same whoever puts them in order.
- **The tools that change a record put the links in order with it**, in that project and
  in those that the change takes a repository from or gives one to, and in no other: an
  answer that spoke of all the rest would hide what the change has done. A tool of its
  own does it when a clone has come or gone, and a command does it for all else. The
  command asks nobody: it can lose no file, and it says nothing that the desk does not.
- **A person can have that command run by itself**, at logon and every ten minutes, by
  a service that the package registers with the platform's own scheduler. Each run ends
  at once, so nothing stays in memory and nothing has to be kept alive. What the person
  gives when they install it is what every run gets, since a scheduler hands over no
  settings of theirs. No tool installs it: an agent does not decide what runs on a
  machine from then on.
- **That a closed project names a repository too is told by nothing.** A visible
  one that names its owner has it then, as though the other were not there. A
  person who minds leaves it out of the visible one.

What holds for making a project and changing its record:

- **Making a project adds what is missing and changes nothing else**: its folder,
  the folders that the form requires and a first record. A record that is there
  is changed by the tool for that alone. The guide that a form requires is not
  written, and the result says that it is missing (see "Guides").
- **Another name for a project goes into its record, and the folder keeps its
  own.** Settings, links and guides hold the folder's path, some of them off the
  desk, and by the record both names lead to it.
- **A project that has ended gets a status, and nothing moves.** Clearing its
  folder away is for the person.
- **A value that a call replaces stands in the call.** An MCP client shows a
  person the arguments alone, so that is where they read what is lost. A call
  that names another value than the one that is there is refused: whoever made it
  has not seen the record as it is now. What a call adds to a list or takes out
  of it names itself.
- **The version of a record that a change replaces goes into the trash**, like
  any file that is replaced, so that a change can be undone. The new one is
  written whole beside its place first, under a name that starts with a dot, and
  is then moved there as every file is. A call that dies in between leaves such
  a file and nothing else.
- **A new name that another project has is refused with that project**, unless
  the call says `shared_name`. A name that two projects have leads to neither, so
  it is given a second time only where a person wants that.
- **A name that is not free is refused in the same words, whatever the reason
  is**: a hidden project, its record, an entry that marks one without a folder, a
  file or a link. That something is there cannot be kept from a caller, since no
  folder is made twice. What it is can.
- **No new project takes over a record that the caller may not see.** A folder
  made under the name of such a record would show it, so the name is not free.
- **The records have one trash, in their folder**, for the owner's account alone.
  An entry there has the audience of its project, by the way back that it gives.
  That is judged before anything of the entry is told, and an entry that the
  caller may not know of is none for it. One that gives no such way is told of
  only where nothing on the desk is closed to the caller. Anybody else is told of
  the trash alone, and never that something in it could be deleted by hand.

What holds for the records of people:

- **They lie in one folder of the desk of their own**, which the layout names, a
  file for each person, for the owner's account alone. A rule of a harness can
  then close that folder and leave the records of projects open. The name of the
  file tells two people of one name apart.
- **A record holds what it takes to answer a person well**: names, handles, the
  languages to write in, a time zone, notes, and the projects with the part the
  person has in each. There is no field for a nationality, a residence or an age.
  No message needs them, and a field asks to be filled in. Nor is there one for a
  permission, such as to merge: the service that grants it knows, and a second place
  would come to disagree. What nobody has confirmed stays out, as in the record of a
  project.
- **An answer is short.** It says on which services a person has a handle. The
  handles, numbers and addresses themselves come only for the services that the
  call names, and notes only of somebody who is looked up. What an agent is not
  handed cannot end up where it does not belong.
- **A handle stands under the name of its service**, whichever that is, and is
  compared without regard to case and without an `@` in front. For the services
  whose addresses are known it is found with the address too, and a telephone
  number by its digits, whichever of the services that go by numbers it is on.
- **A lookup never guesses, and leaves no dead end.** What matches a name or a
  handle as a whole is given, and all of it, since one of two people is the wrong
  one. Only where nothing does come the hints, marked as such: the same handle on
  another service, or a part of a name. Where somebody matches whole, the names of
  others that hold the query stand beside, so that the one `Jane` who is recorded
  by the first name alone is not taken for the only one.
- **A project that the caller may not see is left out of a person's answer**, and
  its area is named as in any other. That a project is gone is said only where
  nothing in its area is closed to the caller, who could not tell it from a hidden
  one otherwise. The others come with the name that people use for them, as their
  records give it, and one that is over is marked: whoever asks what somebody works on
  means what is going on.
- **The owner of the desk can have a record** that says so with `self`. An agent
  then tells their messages from those of others.
- **No other tool says a word of these records**, not even that the layout names a
  folder for them: neither the view of the desk nor its check, a refusal or the
  way that a path into that folder is refused.
- **What holds for a change of a project's record holds here**: what a call
  replaces stands in the call, the version before goes into a trash, and an
  approval is held against what the record says by then.
- **Nobody is recorded twice without a word.** A name or a handle that another
  record has is refused with that record, unless the call says `another_person`.
  An agent that meets a new handle of somebody would else make a second person of
  them, and a lookup would find the half of what is known.
- **Their trash lies in their folder, and the tools of the trash do not know of
  it.** A list there would name people to a caller that has no `people`. The
  tools for people discard, list and bring back. The command that empties the
  trashes takes this one along and tells how many records it holds, and of nobody.
- **One person can be forgotten without the rest of the trash.** Whoever asks for it
  has a right to it, and nobody should have to give up every other way back for that.
  The command takes the versions of one record alone. The tool that lets a record go
  names that command, and the other records in which the person still stands: by a
  handle, or by a name in a note.
- **No change of a project changes the record of a person.** One that is gone
  stays there, and a lookup says so. A folder that a person has renamed is found by
  the old name as soon as the project's record has it, and the people who work on it
  with it. What somebody worked on is not undone by clearing up.
- **A change tells nothing of a project that the caller may not see.** The entry
  stays as it is, also where the call takes out all the others. Were it named, a
  prompt or a refusal would say what a read leaves out.

## The package's settings

| Setting            | Type                         | Unset                                                                                  |
| ------------------ | ---------------------------- | -------------------------------------------------------------------------------------- |
| `layout_file`      | path                         | `layout.json` in the package's folder under `$XDG_CONFIG_HOME`, else under `~/.config` |
| `clearance`        | one of the four audiences    | `private`: the caller sees everything but what is `restricted`                         |
| `open_places`      | paths from the desk's root   | nothing beside what `clearance` gives                                                  |
| `draft_idle_days`  | whole number, 1 to 3650      | no draft is flagged                                                                    |
| `inbox_wait_days`  | whole number, 1 to 3650      | no inbox item is flagged                                                               |
| `guide_max_chars`  | whole number, 500 to 100,000 | no guide is flagged for its length                                                     |
| `prompt_max_chars` | whole number, 300 to 4000    | the text of a prompt may have 2000 characters, whatever stands above it                |

- **A row is the plan until its tool is built**, and a change that settles a
  setting another way changes its row first.
- **The entry points resolve the default of `layout_file`**, so `src/core/`
  never learns the package's name.
- **What describes the desk is in the layout, what bounds a caller in a
  setting.** Two harnesses on one machine then see one desk, and can still be
  given different parts of it.

## Limits

These are first values, set before any tool was built. A change that finds one
wrong changes it here first, with what was measured. A walk over 55,000 files
took a little over a second on a laptop.

| What                                                | Limit                                                      |
| --------------------------------------------------- | ---------------------------------------------------------- |
| what a read walks in one call                       | 500,000 entries and 30 seconds                             |
| what a write looks through, each time it is checked | 50,000 entries and 5 seconds                               |
| the items of one write                              | 50, in a list of at most 2000 characters                   |
| the rows of a page                                  | 50, and 200 when asked for                                 |
| the levels of an item that `view` shows             | 2, and 8 when asked for                                    |
| the entries that `view` shows of them               | 200, in at most 64 KiB, with the number of all             |
| the largest files that `view` names                 | 10                                                         |
| the paths of one kind that stand beside a result    | 50, in at most 16 KiB, with the number of all              |
| the guides that come with a job's folder            | 32 KiB together, the nearest first; one past it is named   |
| what the check reads of one guide                   | 400,000 bytes; one past it is too long without a limit too |
| the passages that an area's guides have in common   | 10, with the number of all                                 |
| the layout file                                     | 256 KiB                                                    |
| the record of a project or a person                 | 64 KiB                                                     |
| the search for clones                               | 20,000 folders, 10 seconds, six levels below a place       |

- **A write looks through less than a read**, because a prompt has 10 seconds to
  describe a call, and the call is checked again before it runs. One that would
  pass the limit is refused as `too_large`. An item that passes it alone is for
  the person to move, with their own tools.
- **A read that ends at its limit gives what it has**, and says that it is
  incomplete.

## The skills

| Skill           | Toolset    | Teaches                                                                                    |
| --------------- | ---------- | ------------------------------------------------------------------------------------------ |
| `desk-work`     | `work`     | how a desk is laid out, who may see what, starting a job, reading the drafts and the inbox |
| `desk-filing`   | `filing`   | bringing what is kept to where it belongs                                                  |
| `desk-trash`    | `trash`    | discarding, bringing back, and what frees space                                            |
| `desk-backlog`  | `filing`   | clearing what has piled up, together with the person                                       |
| `desk-guides`   | `work`     | writing a guide as a prompt                                                                |
| `desk-projects` | `projects` | finding a project by any of its names, making one, and keeping its record                  |
| `desk-people`   | `people`   | finding out who somebody is, recording it, and what may be done with what is recorded      |

- **The person decides what is kept, discarded or left.** An agent proposes,
  with its reason, and an item without an answer stays where it is. The prompt
  of a write is the last question, not the first.
- **Nothing goes beyond its audience.** Before an agent puts something from the
  desk into an issue, a commit, a message or a call to another service, it looks
  at who may see the project, whose name counts too, and asks the person where
  that would go too far.
- **A draft is no source.** An agent takes facts from what is kept, and checks
  there what it finds in a draft before it relies on it.
- **A skill assigns no roles** and names no harness, consumer or agent. Who may
  file or discard is settled by the toolsets a caller is given.
- **A description is in English and also holds the Japanese phrases a request
  uses.** A skill is loaded by its description, and the requests come in both
  languages. A further language is added the same way.

## Toolsets

| Toolset    | Tools                                                                                                      | On by default |
| ---------- | ---------------------------------------------------------------------------------------------------------- | ------------- |
| `work`     | `desk_layout_read`, `desk_draft_read`, `desk_draft_ensure`, `desk_inbox_read`                              | yes           |
| `filing`   | `desk_draft_promote`, `desk_inbox_move`                                                                    | yes           |
| `trash`    | `desk_trash_read`, `desk_trash_add`, `desk_trash_restore`                                                  | yes           |
| `projects` | `desk_project_read`, `desk_project_ensure`, `desk_project_edit`, `desk_project_link`                       | no            |
| `people`   | `desk_person_read`, `desk_person_ensure`, `desk_person_edit`, `desk_person_discard`, `desk_person_restore` | no            |
| `grants`   | the grant tools of "Writes no one is there to approve"                                                     | no            |

- **The cut is what a caller can be given**: working on a job, bringing files
  to where they stay, discarding. A person who wants an agent to draft and
  nothing else turns the other two off. A toolset per domain would put reading
  the drafts and emptying them into one.
- **The three for files are on by default**, nine tools. A backlog needs all of
  them, every write goes through an approval, and none of them loses a file.
- **`projects` and `people` are off by default and apart.** Not every desk
  needs records, and a caller that may see the projects need not see who works
  on them.
- **A row is the plan until its tool is built.** A change that cuts a tool
  another way changes its row first.
