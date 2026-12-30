import { repositoryAddress, type RepositoryAddress } from "./address"

/** What git takes for white space in its settings. */
const SPACES: ReadonlySet<string> = new Set([" ", "\t", "\r", "\n"])

const COMMENT_MARKS: ReadonlySet<string> = new Set(["#", ";"])

/** What a character behind a backslash stands for in a value; git refuses any other. */
const ESCAPES: ReadonlyMap<string, string> = new Map([
  ["t", "\t"],
  ["b", "\b"],
  ["n", "\n"],
  ['"', '"'],
  ["\\", "\\"],
])

/** A section header: the name of the section, and that of a subsection in quotes. */
const SECTION = /\[([a-z0-9.-]+)(?:[ \t\r]+"([^"\\\n]*(?:\\.[^"\\\n]*)*)")?\]/iy

/** The name of a setting, and the `=` before its value where it has one. */
const SETTING = /([a-z][a-z0-9-]*)[ \t\r]*(=)?/iy

/** The older spelling of the header of a remote, which counts without regard to case. */
const DOTTED_REMOTE = "remote."

/** A URL with a scheme, or the form of ssh: git takes all else for a path on the disk. */
const NAMES_A_SERVER = /^[^/]*:/

function matchAt(pattern: RegExp, text: string, at: number): RegExpExecArray | null {
  pattern.lastIndex = at
  return pattern.exec(text)
}

function lineEnd(text: string, from: number): number {
  const end = text.indexOf("\n", from)
  return end < 0 ? text.length : end
}

/** The value that starts at `from` and where it ends; `undefined` where git would refuse it. */
function readValue(text: string, from: number): { value: string; end: number } | undefined {
  let value = ""
  // White space outside quotes is part of the value only where something follows it.
  let spaces = ""
  let quoted = false
  let comment = false
  for (let at = from; ; at += 1) {
    const char = text[at]
    if (char === undefined || char === "\n") return quoted ? undefined : { value, end: at }
    if (comment) continue
    if (!quoted && SPACES.has(char)) {
      if (value !== "") spaces += char
      continue
    }
    if (!quoted && COMMENT_MARKS.has(char)) {
      comment = true
      continue
    }
    let next = char
    if (char === "\\") {
      at += 1
      // A backslash at the end of a line joins the next one to the value.
      if (text[at] === "\n") continue
      const escaped = ESCAPES.get(text[at] ?? "")
      if (escaped === undefined) return undefined
      next = escaped
    } else if (char === '"') {
      quoted = !quoted
      next = ""
    }
    value += spaces + next
    spaces = ""
  }
}

/** The name of the remote whose section a header opens. */
function remoteOf([, section, subsection]: RegExpExecArray): string | undefined {
  const name = section!.toLowerCase()
  if (subsection !== undefined) return name === "remote" ? subsection.replace(/\\(.)/g, "$1") : undefined
  return name.startsWith(DOTTED_REMOTE) ? name.slice(DOTTED_REMOTE.length) : undefined
}

/** The first `url` of each remote, an empty one taking back those before; `undefined` where git would refuse the file. */
function remoteUrls(config: string): ReadonlyMap<string, string> | undefined {
  const text = config.replaceAll("\r\n", "\n")
  const urls = new Map<string, string>()
  let remote: string | undefined
  let at = 0
  while (at < text.length) {
    const char = text[at]!
    if (SPACES.has(char)) at += 1
    else if (COMMENT_MARKS.has(char)) at = lineEnd(text, at)
    else if (char === "[") {
      const header = matchAt(SECTION, text, at)
      if (header === null) return undefined
      remote = remoteOf(header)
      at += header[0].length
    } else {
      const setting = matchAt(SETTING, text, at)
      if (setting === null) return undefined
      const [whole, name, equals] = setting
      at += whole.length
      if (equals === undefined) {
        if (at < text.length && text[at] !== "\n") return undefined
        continue
      }
      const read = readValue(text, at)
      if (read === undefined) return undefined
      at = read.end
      if (remote === undefined || name!.toLowerCase() !== "url") continue
      if (read.value === "") urls.delete(remote)
      else if (!urls.has(remote)) urls.set(remote, read.value)
    }
  }
  return urls
}

/**
 * The address of the repository that the settings of a clone name: that of the
 * remote `origin`, else of the only remote. `undefined` where there is no such
 * remote or it is a path on the disk. The text is read as git reads it, but
 * neither `include` nor `insteadOf` is followed, so a remote that leans on them
 * is taken as it is written.
 */
export function remoteAddress(config: string): RepositoryAddress | undefined {
  const urls = remoteUrls(config)
  if (urls === undefined) return undefined
  const url = urls.get("origin") ?? (urls.size === 1 ? [...urls.values()][0] : undefined)
  return url !== undefined && NAMES_A_SERVER.test(url) ? repositoryAddress(url) : undefined
}
