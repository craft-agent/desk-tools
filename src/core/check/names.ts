import { lineFinder, unpiled, UNSPACED_LETTERS, type LineFound } from "./prose"

/** A letter or digit that a word of a spaced script goes on with. */
const SPACED = new RegExp(
  String.raw`^(?![${UNSPACED_LETTERS}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}])[\p{L}\p{M}\p{N}]$`,
  "u",
)

function isSpaced(character: string | undefined): boolean {
  return character !== undefined && SPACED.test(character)
}

/** Whether the name at a place is a word of its own and no part of a longer one. */
function standsAlone(text: string, at: number, name: string): boolean {
  const characters = [...name]
  // Two units back reach a whole character, also one outside the basic plane.
  const before = [...text.slice(Math.max(0, at - 2), at)].at(-1)
  const next = text.codePointAt(at + name.length)
  const after = next === undefined ? undefined : String.fromCodePoint(next)
  return !(isSpaced(characters[0]) && isSpaced(before)) && !(isSpaced(characters.at(-1)) && isSpaced(after))
}

function firstWord(text: string, name: string): number | undefined {
  for (let at = text.indexOf(name); at >= 0; at = text.indexOf(name, at + 1)) {
    if (standsAlone(text, at, name)) return at
  }
  return undefined
}

/**
 * The projects that a text names, as their folders are spelled, each once at
 * its first line. The text is the whole guide: a name in code or in a comment
 * reaches whoever is handed the guide all the same.
 */
export function namedProjects(text: string, projects: readonly { name: string; path: string }[]): LineFound[] {
  const whole = unpiled(text).normalize("NFC")
  const lineOf = lineFinder(whole)
  return projects.flatMap(({ name, path }) => {
    const at = firstWord(whole, name.normalize("NFC"))
    return at === undefined ? [] : [{ line: lineOf(at), text: path }]
  })
}
