import { MAX_NAME_BYTES } from "../layout/names"
import { lineFinder, unpiled, withoutCode, type Prose } from "./prose"

/**
 * A path as a text names it; `at` is where, which the mentions are told in the
 * order of. `longer` gives the names with a space that a word of code may be
 * the start of.
 */
export type Mention = { path: string; at: number; line: number; link: boolean; longer?: () => Iterable<string> }

/** What stands for more than one path, or for one that is yet to be filled in. */
const PLACEHOLDER = /[<>*?{}[\]$|…]|\.\.\./
const SCHEME = /^[a-z][a-z0-9+.-]*:/i
/** A place off the desk, which is never looked at. */
const ABSOLUTE = /^[/~]/
/** Punctuation of the sentence around a path; the dots of `.` and `..` are part of it. */
const TRAILING_PUNCTUATION = /(?<![./,;:])[.,;:]+$/
/** The line, or the line and column, that may follow a path. */
const POSITION = /(?::\d+){1,2}$/
/** The word after which a path that starts with `.` or `..` is read from another folder than the guide's. */
const CHANGE_DIRECTORY = /(?:^|[(;&|])cd$/
const FROM_HERE = /^\.\.?\//
/** The most characters of a name that words are joined to; what is longer would be past what the system takes. */
const MAX_JOINED_CHARS = 512
/** The target of a link or an image: in angle brackets, or up to a space, with one level of round brackets in it. */
const LINK = /\]\([ \t]*(<[^<>\n]*>|(?:[^()\s]|\([^()\s]*\))+)/g
/** A link's definition with nothing but a title after it, so that a line such as `[Note]: keep it` is mostly none. */
const DEFINITION =
  /^ {0,3}\[(?!\^)[^\]\n]+\]:[ \t]*(<[^<>\n]*>|\S+)(?:[ \t]+(?:"[^"\n]*"|'[^'\n]*'|\([^()\n]*\)))?[ \t]*$/gm

function decoded(target: string): string {
  try {
    return unpiled(decodeURIComponent(target))
  } catch {
    return target
  }
}

function trimmed(path: string): string {
  return path.replace(TRAILING_PUNCTUATION, "").replace(POSITION, "")
}

function beforeFragment(path: string): string {
  const at = path.indexOf("#")
  return at < 0 ? path : path.slice(0, at)
}

/** The path a word of code or a link's target names, or `undefined` where it names none to look for. */
function pathOf(word: string, link: boolean): string | undefined {
  const bracketed = link && word.startsWith("<") && word.endsWith(">")
  const written = beforeFragment(bracketed ? word.slice(1, -1) : word)
  if (PLACEHOLDER.test(written)) return undefined
  const path = link ? decoded(trimmed(written)) : trimmed(written)
  return path === "" || SCHEME.test(path) || ABSOLUTE.test(path) ? undefined : path
}

function mayBeAName(path: string): boolean {
  return path.length <= MAX_JOINED_CHARS && path.split("/").every((part) => Buffer.byteLength(part) <= MAX_NAME_BYTES)
}

/** One word of code joined with each run of the words after it, as the text has them, a line break a space. */
function* joinedFrom(code: string, words: readonly RegExpExecArray[], first: number): Generator<string> {
  const from = words[first]!.index
  for (let last = first + 1; last < words.length; last++) {
    const joined = code.slice(from, words[last]!.index + words[last]![0].length).replace(/\n/g, " ")
    if (!mayBeAName(joined)) return
    yield trimmed(joined)
    if (joined.includes("#")) yield trimmed(beforeFragment(joined))
  }
}

/** The paths a text names: the words of inline code that hold a `/`, and the targets of links. */
export function mentionsIn(prose: Prose): Mention[] {
  const lineOf = lineFinder(prose.text)
  const found: Mention[] = []
  const add = (word: string, at: number, link: boolean, longer?: Mention["longer"]) => {
    const path = pathOf(word, link)
    if (path !== undefined && (link || path.includes("/"))) found.push({ path, at, line: lineOf(at), link, longer })
  }
  for (const { code, start } of prose.code) {
    const words = [...code.matchAll(/\S+/g)]
    let moved = false
    for (const [index, { 0: word, index: at }] of words.entries()) {
      if (CHANGE_DIRECTORY.test(word)) moved = true
      else if (!moved || !FROM_HERE.test(word)) add(word, start + at, false, () => joinedFrom(code, words, index))
    }
  }
  const unquoted = withoutCode(prose)
  for (const pattern of [LINK, DEFINITION]) {
    for (const match of unquoted.matchAll(pattern)) add(match[1]!, match.index, true)
  }
  return found.sort((a, b) => a.at - b.at)
}
