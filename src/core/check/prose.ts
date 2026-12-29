/** The letters of scripts that write no space between words, as a class of a `u` pattern. */
export const UNSPACED_LETTERS = String.raw`\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー`

/** What a check found in a guide's text, and the line it starts on. */
export type LineFound = { line: number; text: string }

/** Inline code: what it holds and where that starts, and where its backticks start and end. */
type Code = { code: string; start: number; from: number; to: number }

/** A guide's text without its fenced code and HTML comments, and the inline code of what is left. */
export type Prose = { text: string; code: Code[] }

/** What may start something that is not prose: a fence, also behind the mark of a list, a comment, or backticks. */
const OPENING = /^[ \t>]*(?:(?:[-*+]|\d{1,9}[.)])[ \t][ \t>]*)?(?<fence>`{3,}(?=[^`\n]*$)|~{3,})|<!--|`+/gm

/** A line that can close a fence. */
const CLOSING = /^[ \t>]*(?<fence>`{3,}|~{3,})[ \t]*$/gm

const COMMENT_START = "<!--"
const COMMENT_END = "-->"

/** A run of more combining marks than any letter carries; the two halfwidth kana marks normalize to such. */
const PILED_MARKS = /([\p{M}\uFF9E\uFF9F]{30})[\p{M}\uFF9E\uFF9F]+/gu

/**
 * A text without the marks that are piled past that: a normalization puts a
 * run of them in order in a time that grows with its square, and nothing else
 * runs meanwhile.
 */
export function unpiled(text: string): string {
  return text.replace(PILED_MARKS, "$1")
}

/** A text with these ranges made spaces, so that every line and column stays where it was. */
function blanked(text: string, ranges: readonly { from: number; to: number }[]): string {
  const parts: string[] = []
  let kept = 0
  for (const { from, to } of ranges) {
    parts.push(text.slice(kept, from), text.slice(from, to).replace(/[^\n]/g, " "))
    kept = to
  }
  parts.push(text.slice(kept))
  return parts.join("")
}

/** Where a fence ends: behind a line with a run of its mark at least as long, else where the text does. */
function fenceEnd(text: string, from: number, fence: string): number {
  CLOSING.lastIndex = from
  for (let match = CLOSING.exec(text); match !== null; match = CLOSING.exec(text)) {
    const run = match.groups!.fence!
    if (run[0] === fence[0] && run.length >= fence.length) return CLOSING.lastIndex
  }
  return text.length
}

/**
 * Finds the run of backticks that closes one: the next of the same length
 * before an empty line. The runs are listed once and each list is walked
 * forward alone, so it has to be asked in the order the runs stand in.
 */
function closerFinder(text: string): (at: number, length: number) => number | undefined {
  const runs = new Map<number, number[]>()
  for (const { 0: run, index } of text.matchAll(/`+/g)) {
    const alike = runs.get(run.length)
    if (alike === undefined) runs.set(run.length, [index])
    else alike.push(index)
  }
  const emptyLines = [...text.matchAll(/\n[ \t]*(?=\n)/g)].map(({ index }) => index)
  const next = new Map<number, number>()
  let passed = 0
  return (at, length) => {
    const alike = runs.get(length) ?? []
    let cursor = next.get(length) ?? 0
    while (cursor < alike.length && alike[cursor]! <= at) cursor++
    next.set(length, cursor)
    while (passed < emptyLines.length && emptyLines[passed]! < at) passed++
    const close = alike[cursor]
    const end = emptyLines[passed]
    return close !== undefined && (end === undefined || end >= close) ? close : undefined
  }
}

/**
 * Reads a guide from its start to its end once, whatever it holds: whichever of
 * a fence, a comment and inline code starts first holds, and a fence or a
 * comment that is never closed runs to the end. The separators of lines and
 * paragraphs, which a pattern takes for the end of a line, are made spaces.
 */
export function proseOf(guide: string): Prose {
  const text = unpiled(guide.replace(/\r\n?/g, "\n").replace(/[\u2028\u2029]/g, " "))
  const closer = closerFinder(text)
  const skipped: { from: number; to: number }[] = []
  const code: Code[] = []
  OPENING.lastIndex = 0
  for (let match = OPENING.exec(text); match !== null; match = OPENING.exec(text)) {
    const { index: from, 0: found } = match
    const fence = match.groups!.fence
    if (fence !== undefined || found === COMMENT_START) {
      let to: number
      if (fence !== undefined) to = fenceEnd(text, OPENING.lastIndex, fence)
      else {
        const end = text.indexOf(COMMENT_END, from + COMMENT_START.length)
        to = end < 0 ? text.length : end + COMMENT_END.length
      }
      skipped.push({ from, to })
      OPENING.lastIndex = to
      continue
    }
    const close = closer(from, found.length)
    if (close === undefined) continue
    const start = from + found.length
    code.push({ code: text.slice(start, close), start, from, to: close + found.length })
    OPENING.lastIndex = close + found.length
  }
  return { text: blanked(text, skipped), code }
}

/** The prose with its inline code blanked as well. */
export function withoutCode({ text, code }: Prose): string {
  return blanked(text, code)
}

/** Gives the line, counted from 1, that a place in a text lies on. */
export function lineFinder(text: string): (index: number) => number {
  const ends = [...text.matchAll(/\n/g)].map(({ index }) => index)
  return (index) => {
    let low = 0
    let high = ends.length
    while (low < high) {
      const middle = (low + high) >> 1
      if (ends[middle]! < index) low = middle + 1
      else high = middle
    }
    return low + 1
  }
}
