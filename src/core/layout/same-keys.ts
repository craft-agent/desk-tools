/** An object the scanner is inside: how often each key came, the last one, and whether a key comes next. */
type ObjectFrame = { times: Map<string, number>; key: string; expectsKey: boolean }

/** An array the scanner is inside, and the place of the item it is at. */
type ArrayFrame = { index: number }

type Frame = ObjectFrame | ArrayFrame

function placeOf(frame: Frame): PropertyKey {
  return "times" in frame ? frame.key : frame.index
}

/** The index of the quote that closes the string opening at `from`. */
function closingQuote(text: string, from: number): number {
  let at = from + 1
  while (at < text.length && text[at] !== '"') at += text[at] === "\\" ? 2 : 1
  return at
}

/** What a person is told of the key that a path from `repeatedKeys` ends at. */
export function repeatedKeyDetail(path: readonly PropertyKey[]): string {
  return `The key "${String(path.at(-1))}" is given twice; only the last would count.`
}

/**
 * The path of every key that an object of the text gives again, each once, or
 * of the first `limit` of them.
 * `JSON.parse` keeps the last of two equal keys without a word, so only the
 * text can tell. The text must be one that `JSON.parse` accepts. The objects
 * and arrays are kept on a list instead of by recursion, so that a deeply
 * nested text cannot overflow the stack.
 */
export function repeatedKeys(text: string, limit = Number.POSITIVE_INFINITY): PropertyKey[][] {
  const repeated: PropertyKey[][] = []
  const open: Frame[] = []
  for (let at = 0; at < text.length && repeated.length < limit; at++) {
    const char = text[at]
    const frame = open.at(-1)
    if (char === '"') {
      const end = closingQuote(text, at)
      if (frame !== undefined && "times" in frame && frame.expectsKey) {
        // What `JSON.parse` makes of the token, since one key has several spellings.
        const key = String(JSON.parse(text.slice(at, end + 1)))
        const times = (frame.times.get(key) ?? 0) + 1
        frame.times.set(key, times)
        frame.key = key
        frame.expectsKey = false
        if (times === 2) repeated.push([...open.slice(0, -1).map(placeOf), key])
      }
      at = end
    } else if (char === "{") {
      open.push({ times: new Map(), key: "", expectsKey: true })
    } else if (char === "[") {
      open.push({ index: 0 })
    } else if (char === "}" || char === "]") {
      open.pop()
    } else if (char === "," && frame !== undefined) {
      if ("times" in frame) frame.expectsKey = true
      else frame.index++
    }
  }
  return repeated
}
