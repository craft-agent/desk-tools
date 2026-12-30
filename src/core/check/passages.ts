import { lineFinder, UNSPACED_LETTERS, type LineFound } from "./prose"

/** A passage is a run of words that weighs at least this much. */
const PASSAGE_WEIGHT = 8
const WORD_WEIGHT = 1
/** A character of a script without spaces counts as a word of its own, and as half of one. */
const UNSPACED_WEIGHT = 0.5

/**
 * What a path or a URL goes on with: all but a space, what sets a phrase off,
 * and Hiragana, which glues the words of a sentence that has no spaces.
 */
const IN_PATH = "[^\\s\\p{Script=Hiragana}\"'`()<>\\[\\]{}|*~、。，．・：；！？「」『』【】（）]"

/**
 * A word: a run that holds a `/`, as a path or a URL does, else one character
 * of a script without spaces, else a run of other letters, marks and numbers.
 * The first is tried at the start of a run alone.
 */
const WORD = new RegExp(
  `(?<path>(?<!${IN_PATH})${IN_PATH}*/${IN_PATH}*)|(?<alone>[${UNSPACED_LETTERS}])|(?:(?![${UNSPACED_LETTERS}])[\\p{L}\\p{M}\\p{N}])+`,
  "gu",
)
/** Punctuation of the sentence after a path, which is no part of it. */
const AFTER_PATH = /(?<![.,;:!?])[.,;:!?]+$/

type Word = { key: string; weight: number; start: number; end: number }

/** The shortest run from one word that is long enough for a passage; `to` is its last word. */
type Window = { key: string; to: number }

/** A text ready to be compared: its words and, of each word that one starts at, the window. */
export type Compared = { body: string; words: Word[]; windows: Window[]; keys: ReadonlySet<string> }

/** Words of a text that follow on one another and are marked alike. */
type Run = { from: number; to: number; mark: string }

/** A guide to compare with others, told by its path. */
type ComparedGuide = { path: string; text: Compared }

/** What words that follow on one another are compared by. */
function keyOf(words: readonly Word[]): string {
  return words.map((word) => word.key).join(" ")
}

function wordsOf(body: string): Word[] {
  return [...body.matchAll(WORD)].map((match) => {
    const word = match.groups!.path === undefined ? match[0] : match[0].replace(AFTER_PATH, "")
    return {
      key: word.normalize("NFKC").toLowerCase(),
      weight: match.groups!.alone === undefined ? WORD_WEIGHT : UNSPACED_WEIGHT,
      start: match.index,
      end: match.index + word.length,
    }
  })
}

function windowsOf(words: readonly Word[]): Window[] {
  const windows: Window[] = []
  let end = 0
  let weight = 0
  for (const [from, first] of words.entries()) {
    while (end < words.length && weight < PASSAGE_WEIGHT) weight += words[end++]!.weight
    if (weight < PASSAGE_WEIGHT) break
    windows.push({ key: keyOf(words.slice(from, end)), to: end - 1 })
    weight -= first.weight
  }
  return windows
}

export function compared(body: string): Compared {
  const words = wordsOf(body)
  const windows = windowsOf(words)
  return { body, words, windows, keys: new Set(windows.map((window) => window.key)) }
}

/** The windows that carry a mark, those that overlap and carry the same one made one run. */
function runsOf({ windows }: Compared, markOf: (key: string) => string | undefined): Run[] {
  const runs: Run[] = []
  let open: Run | undefined
  for (const [from, { key, to }] of windows.entries()) {
    const mark = markOf(key)
    if (mark === undefined) continue
    if (open !== undefined && open.mark === mark && from <= open.to) open.to = to
    else {
      open = { from, to, mark }
      runs.push(open)
    }
  }
  return runs
}

/** A run as the text writes it, on one line. */
function written({ body, words }: Compared, { from, to }: Run): string {
  return body.slice(words[from]!.start, words[to]!.end).replace(/\s+/g, " ")
}

/** The passages of a text that a guide above holds as well; `above` is given the nearest first. */
export function sharedPassages(text: Compared, above: readonly ComparedGuide[]): (LineFound & { with: string[] })[] {
  const lineOf = lineFinder(text.body)
  const holder = (key: string) => above.find((upper) => upper.text.keys.has(key))?.path
  return runsOf(text, holder).map((run) => ({
    line: lineOf(text.words[run.from]!.start),
    text: written(text, run),
    with: [run.mark],
  }))
}

/** Of each window that no guide above holds, the guides that hold it, by their places in the list. */
function holdersOf(guides: readonly { text: Compared }[], above: readonly Compared[]): Map<string, number[]> {
  const holders = new Map<string, number[]>()
  for (const [at, { text }] of guides.entries()) {
    for (const key of text.keys) {
      if (above.some((upper) => upper.keys.has(key))) continue
      const held = holders.get(key)
      if (held === undefined) holders.set(key, [at])
      else held.push(at)
    }
  }
  return holders
}

/** The guides that hold a window lying within a run, by their places in the list. */
function holdingWithin({ windows }: Compared, { from, to }: Run, holders: ReadonlyMap<string, number[]>): number[] {
  const within = windows.slice(from, to + 1).filter((window) => window.to <= to)
  const holding = new Set(within.flatMap((window) => holders.get(window.key) ?? []))
  return [...holding].sort((a, b) => a - b)
}

/**
 * The passages that two or more guides have in common, in whole or in part, and
 * that none above them holds: those in the most guides first, then the longest.
 * Overlapping windows make one passage whichever guides hold each of them, so
 * that a sentence worded a little differently does not come in pieces.
 */
export function repeatedPassages(
  guides: readonly ComparedGuide[],
  above: readonly Compared[],
): { text: string; with: string[] }[] {
  const holders = holdersOf(guides, above)
  const found = new Map<string, { text: string; with: string[]; weight: number }>()
  for (const [at, { text }] of guides.entries()) {
    // The first guide that holds a window tells it, so that each passage comes up once.
    const runs = runsOf(text, (key) => {
      const held = holders.get(key)
      return held !== undefined && held.length > 1 && held[0] === at ? "told" : undefined
    })
    for (const run of runs) {
      const words = text.words.slice(run.from, run.to + 1)
      const same = keyOf(words)
      if (found.has(same)) continue
      found.set(same, {
        text: written(text, run),
        with: holdingWithin(text, run, holders).map((index) => guides[index]!.path),
        weight: words.reduce((sum, word) => sum + word.weight, 0),
      })
    }
  }
  return [...found.values()]
    .sort((a, b) => b.with.length - a.with.length || b.weight - a.weight)
    .map(({ text, with: holding }) => ({ text, with: holding }))
}
